import React, { useState } from "react";
import { useGetManagers, getGetManagersQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Search, Info } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { motion } from "framer-motion";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Progress } from "@/components/ui/progress";

export default function Gerentes() {
  const [search, setSearch] = useState("");
  const [playStyle, setPlayStyle] = useState("ALL");
  const debouncedSearch = useDebounce(search, 500);

  const params = {
    search: debouncedSearch || undefined,
    playStyle: playStyle === "ALL" ? undefined : playStyle,
  };

  const { data: managers, isLoading } = useGetManagers(params, {
    query: {
      queryKey: getGetManagersQueryKey(params),
    }
  });

  return (
    <div className="p-8 max-w-7xl mx-auto w-full space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Gerentes</h1>
        <p className="text-muted-foreground">Encontre o mestre tático para liderar sua equipe à glória.</p>
      </div>

      <div className="bg-card border border-card-border p-4 rounded-xl flex flex-col md:flex-row gap-4 items-center">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input 
            placeholder="Buscar por nome..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-background border-card-border focus-visible:ring-primary"
          />
        </div>
        <Select value={playStyle} onValueChange={setPlayStyle}>
          <SelectTrigger className="w-full md:w-[220px] bg-background border-card-border">
            <SelectValue placeholder="Estilo de Jogo" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todos os Estilos</SelectItem>
            <SelectItem value="Possession Game">Possession Game</SelectItem>
            <SelectItem value="Quick Counter">Quick Counter</SelectItem>
            <SelectItem value="Long Ball Counter">Long Ball Counter</SelectItem>
            <SelectItem value="Out Wide">Out Wide</SelectItem>
            <SelectItem value="Long Ball">Long Ball</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-64 bg-card border border-card-border rounded-xl animate-pulse" />
          ))}
        </div>
      ) : managers && managers.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {managers.map((manager, idx) => (
            <motion.div 
              key={manager.id} 
              initial={{ opacity: 0, y: 10 }} 
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.05 }}
              className="bg-card border border-card-border rounded-xl overflow-hidden hover:border-primary/50 transition-colors flex flex-col"
            >
              <div className="p-5 border-b border-card-border flex items-center justify-between bg-card-border/10">
                <div className="flex-1 min-w-0 mr-4">
                  <h3 className="font-bold text-xl text-white truncate" title={manager.name}>{manager.name}</h3>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-xs text-muted-foreground">{manager.nationality}</span>
                  </div>
                </div>
              </div>
              <div className="p-5 flex flex-col gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-sm font-medium text-white">Estilo de Jogo</span>
                    <Badge variant="outline" className="border-primary/30 text-primary bg-primary/10">
                      {manager.playStyle}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2 line-clamp-2 min-h-[40px]">
                    {manager.description || "Treinador tático de alto nível."}
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Ataque</span>
                      <span className="font-mono text-white">{manager.attacking || 70}</span>
                    </div>
                    <Progress value={manager.attacking || 70} className="h-1.5 bg-card-border" />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Defesa</span>
                      <span className="font-mono text-white">{manager.defending || 70}</span>
                    </div>
                    <Progress value={manager.defending || 70} className="h-1.5 bg-card-border" />
                  </div>
                </div>

                <div className="mt-2 pt-4 border-t border-card-border">
                  <div className="flex items-center gap-1 mb-2">
                    <span className="text-xs font-medium text-muted-foreground">Formações Compatíveis</span>
                    <Tooltip>
                      <TooltipTrigger>
                        <Info className="w-3 h-3 text-muted-foreground" />
                      </TooltipTrigger>
                      <TooltipContent>Formações onde este treinador atinge química máxima.</TooltipContent>
                    </Tooltip>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {manager.supportedFormations.map(form => (
                      <Badge key={form} variant="secondary" className="text-[10px] px-1.5 py-0 bg-secondary/50">
                        {form}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      ) : (
        <div className="py-20 text-center border border-dashed border-card-border rounded-xl bg-card/50">
          <p className="text-muted-foreground">Nenhum gerente encontrado.</p>
        </div>
      )}
    </div>
  );
}
