import React, { useState } from "react";
import { useGetPlayers, useGetFormations, useAnalyzeTeam, getGetPlayersQueryKey, getGetFormationsQueryKey } from "@workspace/api-client-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { PlayerCard } from "@/components/PlayerCard";
import { Badge } from "@/components/ui/badge";
import { Loader2, Plus, X, BrainCircuit } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDebounce } from "@/hooks/use-debounce";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import type { Player } from "@workspace/api-client-react";
import { ResponsiveContainer, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar } from "recharts";

function PlayerSelector({ onSelect, excludeIds }: { onSelect: (p: Player) => void, excludeIds: number[] }) {
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const { data } = useGetPlayers({ search: debouncedSearch || undefined, limit: 10 }, {
    query: { queryKey: getGetPlayersQueryKey({ search: debouncedSearch || undefined, limit: 10 }) }
  });

  return (
    <div className="space-y-4">
      <Input 
        placeholder="Buscar jogador..." 
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="bg-background border-card-border"
      />
      <ScrollArea className="h-[300px] w-full">
        <div className="space-y-2 pr-4">
          {data?.players?.filter(p => !excludeIds.includes(p.id)).map(player => (
            <div key={player.id} className="flex items-center justify-between p-2 rounded-lg bg-card border border-card-border hover:border-primary/50 transition-colors">
              <div>
                <p className="font-medium text-white">{player.name}</p>
                <div className="flex gap-2 text-xs text-muted-foreground mt-1">
                  <Badge variant="outline" className="text-[10px] py-0">{player.position}</Badge>
                  <span>{player.club}</span>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono font-bold text-primary">{player.overall}</span>
                <Button size="sm" variant="ghost" onClick={() => onSelect(player)}>
                  <Plus className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ))}
          {(!data?.players || data.players.length === 0) && (
            <p className="text-center text-muted-foreground py-4 text-sm">Nenhum jogador encontrado.</p>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

export default function Analise() {
  const [selectedPlayers, setSelectedPlayers] = useState<Player[]>([]);
  const [formation, setFormation] = useState<string>("");
  const [pickerOpen, setPickerOpen] = useState(false);

  const { data: formations } = useGetFormations({
    query: { queryKey: getGetFormationsQueryKey() }
  });

  const analyzeTeam = useAnalyzeTeam();
  const analysis = analyzeTeam.data;

  const handleAnalyze = () => {
    if (selectedPlayers.length === 0 || !formation) return;
    analyzeTeam.mutate({
      data: {
        playerIds: selectedPlayers.map(p => p.id),
        formation: formation,
        managerId: null
      }
    });
  };

  const chartData = analysis ? [
    { subject: "Ataque", A: analysis.attackRating, fullMark: 100 },
    { subject: "Meio-campo", A: analysis.midfieldRating, fullMark: 100 },
    { subject: "Defesa", A: analysis.defenseRating, fullMark: 100 },
    { subject: "Química", A: analysis.chemistryScore, fullMark: 100 },
    { subject: "Geral", A: analysis.overallRating, fullMark: 100 },
  ] : [];

  return (
    <div className="p-8 max-w-7xl mx-auto w-full space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Análise de Time</h1>
        <p className="text-muted-foreground">Construa seu elenco e receba uma análise tática detalhada da IA.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-card border border-card-border rounded-xl p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold text-white">Seu Elenco ({selectedPlayers.length}/11)</h2>
              <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
                <DialogTrigger asChild>
                  <Button disabled={selectedPlayers.length >= 11}>
                    <Plus className="w-4 h-4 mr-2" /> Adicionar Jogador
                  </Button>
                </DialogTrigger>
                <DialogContent className="bg-card border-card-border text-foreground">
                  <DialogHeader>
                    <DialogTitle>Selecione um jogador</DialogTitle>
                  </DialogHeader>
                  <PlayerSelector 
                    excludeIds={selectedPlayers.map(p => p.id)} 
                    onSelect={(p) => {
                      setSelectedPlayers(prev => [...prev, p]);
                      setPickerOpen(false);
                    }} 
                  />
                </DialogContent>
              </Dialog>
            </div>

            {selectedPlayers.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {selectedPlayers.map(player => (
                  <div key={player.id} className="relative group">
                    <button 
                      onClick={() => setSelectedPlayers(prev => prev.filter(p => p.id !== player.id))}
                      className="absolute -top-2 -right-2 z-10 bg-destructive text-destructive-foreground rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <X className="w-3 h-3" />
                    </button>
                    <div className="scale-95 origin-top-left w-[105%]">
                      <PlayerCard player={player} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-20 text-center border border-dashed border-card-border rounded-xl bg-background/50">
                <p className="text-muted-foreground">Nenhum jogador selecionado.</p>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 space-y-6">
          <div className="bg-card border border-card-border rounded-xl p-6">
            <h3 className="font-bold text-lg text-white mb-4">Configuração Tática</h3>
            <div className="space-y-4">
              <div>
                <label className="text-sm font-medium text-muted-foreground mb-1 block">Formação</label>
                <Select value={formation} onValueChange={setFormation}>
                  <SelectTrigger className="bg-background border-card-border">
                    <SelectValue placeholder="Selecione a formação..." />
                  </SelectTrigger>
                  <SelectContent>
                    {formations?.map(f => (
                      <SelectItem key={f.id} value={f.name}>{f.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button 
                className="w-full font-bold" 
                size="lg" 
                onClick={handleAnalyze}
                disabled={selectedPlayers.length === 0 || !formation || analyzeTeam.isPending}
              >
                {analyzeTeam.isPending ? <Loader2 className="w-5 h-5 animate-spin" /> : <><BrainCircuit className="w-5 h-5 mr-2" /> Analisar Time</>}
              </Button>
            </div>
          </div>

          {analysis && (
            <div className="bg-card border border-primary/50 shadow-[0_0_15px_rgba(34,197,94,0.15)] rounded-xl p-6 space-y-6">
              <h3 className="font-bold text-xl text-white text-center">Relatório APOLO</h3>
              
              <div className="flex justify-center h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart cx="50%" cy="50%" outerRadius="80%" data={chartData}>
                    <PolarGrid stroke="hsl(var(--card-border))" />
                    <PolarAngleAxis dataKey="subject" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 10 }} />
                    <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                    <Radar name="Time" dataKey="A" stroke="hsl(var(--primary))" fill="hsl(var(--primary))" fillOpacity={0.4} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>

              <div className="grid grid-cols-2 gap-4 text-center">
                <div className="bg-background rounded-lg p-3 border border-card-border">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Overall</p>
                  <p className="text-3xl font-bold text-white font-mono">{analysis.overallRating}</p>
                </div>
                <div className="bg-background rounded-lg p-3 border border-card-border">
                  <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Química</p>
                  <p className="text-3xl font-bold text-primary font-mono">{analysis.chemistryScore}</p>
                </div>
              </div>

              <div className="space-y-4 pt-4 border-t border-card-border">
                <div>
                  <h4 className="text-sm font-bold text-white mb-2 flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-primary" /> Pontos Fortes
                  </h4>
                  <ul className="text-sm text-muted-foreground space-y-1 pl-4 list-disc">
                    {analysis.strengths.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white mb-2 flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-destructive" /> Pontos Fracos
                  </h4>
                  <ul className="text-sm text-muted-foreground space-y-1 pl-4 list-disc">
                    {analysis.weaknesses.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
