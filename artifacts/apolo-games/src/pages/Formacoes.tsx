import React from "react";
import { useGetFormations, getGetFormationsQueryKey } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";

export default function Formacoes() {
  const { data: formations, isLoading } = useGetFormations({
    query: { queryKey: getGetFormationsQueryKey() }
  });

  return (
    <div className="p-8 max-w-7xl mx-auto w-full space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Formações Táticas</h1>
        <p className="text-muted-foreground">Analise as opções táticas e suas avaliações para dominar o campo.</p>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-72 bg-card border border-card-border rounded-xl animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {formations?.map((form) => (
            <div key={form.id} className="bg-card border border-card-border rounded-xl overflow-hidden hover:border-primary/50 transition-colors flex flex-col">
              <div className="p-5 border-b border-card-border flex items-center justify-between bg-card-border/10">
                <h3 className="font-bold text-2xl text-white tracking-widest font-mono">{form.name}</h3>
                <Badge variant="outline" className="border-primary/30 text-primary uppercase text-[10px]">
                  {form.style}
                </Badge>
              </div>
              <div className="p-5 flex-1 flex flex-col gap-6">
                <p className="text-sm text-muted-foreground line-clamp-2 min-h-[40px]">
                  {form.description}
                </p>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground font-medium uppercase tracking-wider">Ataque</span>
                      <span className="font-mono text-white">{form.attackRating || 0}/100</span>
                    </div>
                    <Progress value={form.attackRating || 0} className="h-2 bg-background [&>div]:bg-amber-500" />
                  </div>
                  
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground font-medium uppercase tracking-wider">Meio-Campo</span>
                      <span className="font-mono text-white">{form.midRating || 0}/100</span>
                    </div>
                    <Progress value={form.midRating || 0} className="h-2 bg-background [&>div]:bg-blue-500" />
                  </div>
                  
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground font-medium uppercase tracking-wider">Defesa</span>
                      <span className="font-mono text-white">{form.defenseRating || 0}/100</span>
                    </div>
                    <Progress value={form.defenseRating || 0} className="h-2 bg-background [&>div]:bg-primary" />
                  </div>
                </div>

                <div className="mt-auto pt-4 border-t border-card-border">
                  <div className="text-[10px] text-muted-foreground uppercase tracking-wider mb-2">Posições em campo</div>
                  <div className="flex flex-wrap gap-1">
                    {form.positions.map((pos, i) => (
                      <span key={i} className="text-xs font-mono font-bold text-white bg-background border border-card-border px-1.5 py-0.5 rounded">
                        {pos}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
