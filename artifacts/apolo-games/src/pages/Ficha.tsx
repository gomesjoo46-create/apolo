import React, { useState } from "react";
import { useGetPlayers, useGetPlayer, getGetPlayersQueryKey, getGetPlayerQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { OverallBadge } from "@/components/PlayerCard";

function StatBar({ label, value, max = 99 }: { label: string, value: number | null | undefined, max?: number }) {
  const val = value || 0;
  const pct = Math.min(100, Math.max(0, (val / max) * 100));
  
  let colorClass = "bg-primary";
  if (val >= 90) colorClass = "bg-amber-500";
  else if (val >= 80) colorClass = "bg-primary";
  else if (val >= 70) colorClass = "bg-blue-500";
  else colorClass = "bg-muted-foreground";

  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground font-medium">{label}</span>
        <span className="font-mono font-bold text-white">{val > 0 ? val : '-'}</span>
      </div>
      <div className="h-2 bg-background rounded-full overflow-hidden border border-card-border/50">
        <div className={`h-full ${colorClass}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function Ficha() {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const debouncedSearch = useDebounce(search, 300);

  const { data: searchResults } = useGetPlayers(
    { search: debouncedSearch || undefined, limit: 10 },
    { query: { queryKey: getGetPlayersQueryKey({ search: debouncedSearch || undefined, limit: 10 }) } }
  );

  const { data: player, isLoading } = useGetPlayer(selectedId!, {
    query: {
      enabled: !!selectedId,
      queryKey: getGetPlayerQueryKey(selectedId!)
    }
  });

  return (
    <div className="p-8 max-w-7xl mx-auto w-full h-[calc(100vh-2rem)] flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Ficha Personalizada</h1>
        <p className="text-muted-foreground">Inspecione todos os atributos de um jogador com visualização detalhada.</p>
      </div>

      <div className="flex flex-col md:flex-row gap-8 flex-1 min-h-0">
        <div className="w-full md:w-80 flex flex-col gap-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input 
              placeholder="Buscar jogador..." 
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-card border-card-border"
            />
          </div>
          
          <ScrollArea className="flex-1 bg-card border border-card-border rounded-xl">
            <div className="p-2 space-y-1">
              {searchResults?.players?.map(p => (
                <button
                  key={p.id}
                  onClick={() => setSelectedId(p.id)}
                  className={`w-full text-left p-3 rounded-lg flex items-center justify-between transition-colors ${
                    selectedId === p.id 
                      ? "bg-primary/20 border border-primary/50 text-white" 
                      : "hover:bg-card-border/50 text-muted-foreground hover:text-foreground border border-transparent"
                  }`}
                >
                  <div>
                    <div className="font-medium text-sm">{p.name}</div>
                    <div className="text-xs opacity-70">{p.club}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-bold">{p.position}</span>
                    <span className={`font-mono font-bold text-sm ${selectedId === p.id ? "text-primary" : ""}`}>{p.overall}</span>
                  </div>
                </button>
              ))}
              {searchResults?.players?.length === 0 && (
                <div className="p-4 text-center text-sm text-muted-foreground">Nenhum resultado.</div>
              )}
            </div>
          </ScrollArea>
        </div>

        <div className="flex-1 bg-card border border-card-border rounded-xl p-8 overflow-y-auto">
          {isLoading ? (
            <div className="h-full flex items-center justify-center">
              <div className="animate-spin w-8 h-8 border-4 border-primary border-t-transparent rounded-full" />
            </div>
          ) : player ? (
            <div className="max-w-3xl mx-auto">
              <div className="flex flex-col md:flex-row gap-8 items-start">
                <div className="w-full md:w-64 flex-shrink-0 bg-background border border-card-border rounded-2xl p-6 relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-primary/20 rounded-full blur-3xl -mr-10 -mt-10" />
                  
                  <div className="relative z-10 flex flex-col items-center text-center">
                    <OverallBadge overall={player.overall} className="text-4xl px-4 py-1 mb-4 border-2" />
                    <h2 className="text-2xl font-bold text-white leading-tight mb-1">{player.name}</h2>
                    <p className="text-muted-foreground text-sm font-medium mb-4">{player.club}</p>
                    
                    <div className="grid grid-cols-2 gap-2 w-full text-left">
                      <div className="bg-card/50 p-2 rounded border border-card-border">
                        <div className="text-[10px] text-muted-foreground uppercase">Posição</div>
                        <div className="font-bold text-white">{player.position}</div>
                      </div>
                      <div className="bg-card/50 p-2 rounded border border-card-border">
                        <div className="text-[10px] text-muted-foreground uppercase">Idade</div>
                        <div className="font-bold text-white">{player.age || '-'}</div>
                      </div>
                      <div className="bg-card/50 p-2 rounded border border-card-border col-span-2">
                        <div className="text-[10px] text-muted-foreground uppercase">Nacionalidade</div>
                        <div className="font-bold text-white truncate">{player.nationality || '-'}</div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex-1 w-full space-y-8">
                  <div>
                    <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                      <div className="w-1.5 h-6 bg-primary rounded-full" />
                      Atributos Principais
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
                      <StatBar label="Ritmo (PAC)" value={player.pace} />
                      <StatBar label="Finalização (SHO)" value={player.shooting} />
                      <StatBar label="Passe (PAS)" value={player.passing} />
                      <StatBar label="Drible (DRI)" value={player.dribbling} />
                      <StatBar label="Defesa (DEF)" value={player.defending} />
                      <StatBar label="Físico (PHY)" value={player.physical} />
                    </div>
                  </div>

                  {/* Mocking detailed stats for visual richness since the API schema only provides the top 6 */}
                  <div>
                    <h3 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                      <div className="w-1.5 h-6 bg-blue-500 rounded-full" />
                      Análise Oculta (Estimada)
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 opacity-70">
                      <StatBar label="Aceleração" value={player.pace ? Math.min(99, player.pace + 2) : null} />
                      <StatBar label="Velocidade Final" value={player.pace ? Math.max(1, player.pace - 2) : null} />
                      <StatBar label="Força do Chute" value={player.shooting ? Math.min(99, player.shooting + 4) : null} />
                      <StatBar label="Resistência" value={player.physical ? player.physical : null} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="h-full flex items-center justify-center text-muted-foreground text-center flex-col gap-4">
              <div className="w-16 h-16 rounded-full bg-card-border/50 flex items-center justify-center">
                <Search className="w-8 h-8 opacity-50" />
              </div>
              <p>Selecione um jogador na lista à esquerda para visualizar sua ficha completa.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
