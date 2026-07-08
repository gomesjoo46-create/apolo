import { Router } from "express";
import { eq } from "drizzle-orm";
import { db, playersTable } from "@workspace/db";
import { AnalyzeTeamBody } from "@workspace/api-zod";

const router = Router();

router.post("/teams/analysis", async (req, res): Promise<void> => {
  const parsed = AnalyzeTeamBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { playerIds, formation } = parsed.data;

  const players = (await Promise.all(
    playerIds.map(id => db.select().from(playersTable).where(eq(playersTable.id, id)).limit(1))
  )).flat();

  // Calculate ratings from player stats
  const attackers = players.filter(p => ["CF", "LW", "RW", "SS"].includes(p.position));
  const midfielders = players.filter(p => ["CM", "CAM", "CDM", "LM", "RM"].includes(p.position));
  const defenders = players.filter(p => ["CB", "LB", "RB", "LWB", "RWB"].includes(p.position));
  const keepers = players.filter(p => p.position === "GK");

  const avg = (arr: number[]) => arr.length > 0 ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 70;

  const attackRating = avg([
    ...attackers.map(p => p.overall),
    ...midfielders.map(p => p.overall),
  ]);
  const midfieldRating = avg(midfielders.map(p => p.overall));
  const defenseRating = avg([
    ...defenders.map(p => p.overall),
    ...keepers.map(p => p.overall),
  ]);
  const overallRating = avg(players.map(p => p.overall));
  const chemistryScore = Math.min(100, Math.round(
    (players.length >= 11 ? 50 : players.length * 4) +
    (overallRating - 70) * 2
  ));

  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const recommendations: string[] = [];

  if (attackRating >= 85) strengths.push("Ataque devastador com alta capacidade de gol");
  else if (attackRating < 78) weaknesses.push("Ataque abaixo da média — considere reforçar os atacantes");

  if (defenseRating >= 85) strengths.push("Defesa sólida e organizada");
  else if (defenseRating < 78) weaknesses.push("Defesa vulnerável — precisa de zagueiros mais fortes");

  if (midfieldRating >= 85) strengths.push("Meio-campo criativo com excelente distribuição");
  else if (midfieldRating < 78) weaknesses.push("Meio-campo fraco — dificulta a construção de jogadas");

  if (players.some(p => p.pace && p.pace >= 90)) strengths.push("Velocidade explosiva em pelo menos um jogador");
  if (players.some(p => p.dribbling && p.dribbling >= 90)) strengths.push("Habilidade técnica excecional no plantel");

  if (players.length < 11) recommendations.push(`Complete o elenco: faltam ${11 - players.length} jogador(es) para a formação ${formation}`);
  if (defenseRating < attackRating - 10) recommendations.push("Equilíbrio tático: reforce a defesa para maior solidez");
  if (overallRating < 82) recommendations.push("Eleve o nível geral: inclua jogadores com overall 85+");
  recommendations.push(`Formação ${formation} escolhida — explore variações para maximizar o potencial do elenco`);

  res.json({
    overallRating,
    attackRating,
    midfieldRating,
    defenseRating,
    chemistryScore,
    strengths,
    weaknesses,
    recommendations,
    players,
  });
});

export default router;
