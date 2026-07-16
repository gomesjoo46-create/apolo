import React, { useState } from "react";
import { useGetPlayers, useComparePlayers, getGetPlayersQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Search, Loader2, ArrowRightLeft, Scale } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { ApoloCard } from "@/components/ApoloCard";
import type { Player } from "@workspace/api-client-react";
import { ResponsiveContainer, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, Legend } from "recharts";

function ComparePlayerSelector({ onSelect }: { onSelect: (p: Player) => void }) {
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
          {data?.players?.map(player => (
            <button key={player.id} onClick={() => onSelect(player)} className="w-full flex items-center justify-between p-3 rounded-lg bg-card border border-card-border hover:border-primary/50 transition-colors text-left">
              <div>
                <p className="font-medium text-white">{player.name}</p>
                <div className="flex gap-2 text-xs text-muted-foreground mt-1">
                  <span className="font-bold">{player.position}</span>
                  <span>{player.club}</span>
                </div>
              </div>
              <span className="font-mono font-bold text-primary text-lg">{player.overall}</span>
            </button>
          ))}
          {(!data?.players || data.players.length === 0) && (
            <p className="text-center text-muted-foreground py-4 text-sm">Nenhum jogador encontrado.</p>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

function StatCompareRow({ label, val1, val2 }: { label: string, val1: number | null | undefined, val2: number | null | undefined }) {
  const v1 = val1 || 0;
  const v2 = val2 || 0;
  
  const w1 = v1 > v2;
  const w2 = v2 > v1;

  return (
    <div className="flex items-center justify-between py-2 border-b border-card-border/50 last:border-0 text-sm">
      <div className={`font-mono w-12 text-center font-bold ${w1 ? 'text-primary' : 'text-muted-foreground'}`}>{v1 || '-'}</div>
      <div className="text-xs uppercase tracking-wider text-muted-foreground font-medium">{label}</div>
      <div className={`font-mono w-12 text-center font-bold ${w2 ? 'text-blue-500' : 'text-muted-foreground'}`}>{v2 || '-'}</div>
    </div>
  );
}

export default function Comparador() {
  const [p1, setP1] = useState<Player | null>(null);
  const [p2, setP2] = useState<Player | null>(null);
  const [p1Open, setP1Open] = useState(false);
  const [p2Open, setP2Open] = useState(false);

  const compareMutation = useComparePlayers();

  const handleCompare = () => {
    if (!p1 || !p2) return;
    compareMutation.mutate({
      data: { playerIds: [p1.id, p2.id] }
    });
  };

  // If we have mutation result, use those full players, otherwise use what we have locally
  const data1 = compareMutation.data ? compareMutation.data.find(p => p.id === p1?.id) || p1 : p1;
  const data2 = compareMutation.data ? compareMutation.data.find(p => p.id === p2?.id) || p2 : p2;

  const chartData = data1 && data2 ? [
    { subject: "PAC", p1: data1.pace || 0, p2: data2.pace || 0, fullMark: 100 },
    { subject: "SHO", p1: data1.shooting || 0, p2: data2.shooting || 0, fullMark: 100 },
    { subject: "PAS", p1: data1.passing || 0, p2: data2.passing || 0, fullMark: 100 },
    { subject: "DRI", p1: data1.dribbling || 0, p2: data2.dribbling || 0, fullMark: 100 },
    { subject: "DEF", p1: data1.defending || 0, p2: data2.defending || 0, fullMark: 100 },
    { subject: "PHY", p1: data1.physical || 0, p2: data2.physical || 0, fullMark: 100 },
  ] : [];

  return (
    <div className="p-8 max-w-7xl mx-auto w-full space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Comparador</h1>
        <p className="text-muted-foreground">Compare atributos lado a lado e decida quem merece a titularidade.</p>
      </div>

      <div className="bg-card border border-card-border rounded-xl p-6 md:p-8">
        {/* ── Player slot pair ─────────────────────────────────────────────── */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-6 md:gap-8 mb-8">

          {/* Player 1 */}
          <div className="flex-1 w-full">
            {p1 ? (
              <div className="space-y-3">
                <div className="max-w-[220px] mx-auto">
                  <ApoloCard
                    name={p1.name}
                    club={p1.club}
                    position={p1.position}
                    overall={p1.overall}
                    nationality={p1.nationality}
                    pace={p1.pace}
                    shooting={p1.shooting}
                    passing={p1.passing}
                    dribbling={p1.dribbling}
                    defending={p1.defending}
                    physical={p1.physical}
                    defaultExpanded={false}
                  />
                </div>
                <Button
                  variant="outline" size="sm"
                  onClick={() => { setP1(null); compareMutation.reset(); }}
                  className="w-full text-muted-foreground"
                >
                  Trocar Jogador 1
                </Button>
              </div>
            ) : (
              <Dialog open={p1Open} onOpenChange={setP1Open}>
                <DialogTrigger asChild>
                  <Button variant="outline" className="w-full h-24 border-dashed border-2 hover:border-primary/50 hover:bg-primary/5 flex flex-col gap-2">
                    <Search className="w-5 h-5 text-muted-foreground" />
                    <span className="text-muted-foreground">Selecionar Jogador 1</span>
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>Selecionar Jogador 1</DialogTitle></DialogHeader>
                  <ComparePlayerSelector onSelect={(p) => { setP1(p); setP1Open(false); setP2((prev: Player | null) => prev?.id === p.id ? null : prev); }} />
                </DialogContent>
              </Dialog>
            )}
          </div>

          {/* VS divider */}
          <div className="flex-shrink-0 bg-background rounded-full p-4 border border-card-border shadow-inner">
            <Scale className="w-8 h-8 text-muted-foreground" />
          </div>

          {/* Player 2 */}
          <div className="flex-1 w-full">
            {p2 ? (
              <div className="space-y-3">
                <div className="max-w-[220px] mx-auto">
                  <ApoloCard
                    name={p2.name}
                    club={p2.club}
                    position={p2.position}
                    overall={p2.overall}
                    nationality={p2.nationality}
                    pace={p2.pace}
                    shooting={p2.shooting}
                    passing={p2.passing}
                    dribbling={p2.dribbling}
                    defending={p2.defending}
                    physical={p2.physical}
                    variant="Destaque"
                    defaultExpanded={false}
                  />
                </div>
                <Button
                  variant="outline" size="sm"
                  onClick={() => { setP2(null); compareMutation.reset(); }}
                  className="w-full text-muted-foreground"
                >
                  Trocar Jogador 2
                </Button>
              </div>
            ) : (
              <Dialog open={p2Open} onOpenChange={setP2Open}>
                <DialogTrigger asChild>
                  <Button variant="outline" className="w-full h-24 border-dashed border-2 hover:border-blue-500/50 hover:bg-blue-500/5 flex flex-col gap-2">
                    <Search className="w-5 h-5 text-muted-foreground" />
                    <span className="text-muted-foreground">Selecionar Jogador 2</span>
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader><DialogTitle>Selecionar Jogador 2</DialogTitle></DialogHeader>
                  <ComparePlayerSelector onSelect={(p) => { setP2(p); setP2Open(false); setP1((prev: Player | null) => prev?.id === p.id ? null : prev); }} />
                </DialogContent>
              </Dialog>
            )}
          </div>
        </div>

        {/* Compare button */}
        {p1 && p2 && (
          <div className="flex justify-center mb-8">
            <Button size="lg" className="w-full max-w-xs font-bold" onClick={handleCompare} disabled={compareMutation.isPending}>
              {compareMutation.isPending ? <Loader2 className="w-5 h-5 animate-spin" /> : <><ArrowRightLeft className="w-5 h-5 mr-2" /> Comparar</>}
            </Button>
          </div>
        )}

        {/* Comparison results (data unchanged) */}
        {data1 && data2 && compareMutation.isSuccess && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 mt-12 border-t border-card-border pt-12">
            <div>
              <h4 className="text-center font-bold text-white mb-6 uppercase tracking-widest text-sm">Visualização Gráfica</h4>
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart cx="50%" cy="50%" outerRadius="70%" data={chartData}>
                    <PolarGrid stroke="hsl(var(--card-border))" />
                    <PolarAngleAxis dataKey="subject" tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 12 }} />
                    <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                    <Radar name={data1.name} dataKey="p1" stroke="hsl(var(--primary))" fill="hsl(var(--primary))" fillOpacity={0.3} />
                    <Radar name={data2.name} dataKey="p2" stroke="hsl(var(--blue-500))" fill="hsl(var(--blue-500))" fillOpacity={0.3} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div>
              <h4 className="text-center font-bold text-white mb-6 uppercase tracking-widest text-sm">Comparação de Atributos</h4>
              <div className="bg-background border border-card-border rounded-xl p-4">
                <StatCompareRow label="Overall" val1={data1.overall} val2={data2.overall} />
                <StatCompareRow label="Ritmo" val1={data1.pace} val2={data2.pace} />
                <StatCompareRow label="Finalização" val1={data1.shooting} val2={data2.shooting} />
                <StatCompareRow label="Passe" val1={data1.passing} val2={data2.passing} />
                <StatCompareRow label="Drible" val1={data1.dribbling} val2={data2.dribbling} />
                <StatCompareRow label="Defesa" val1={data1.defending} val2={data2.defending} />
                <StatCompareRow label="Físico" val1={data1.physical} val2={data2.physical} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
