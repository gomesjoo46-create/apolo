import React, { useState } from "react";
import { useGetCatalog, getGetCatalogQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { PlayerApoloCard } from "@/components/ApoloCard";
import type { Manager } from "@workspace/api-client-react";
import { Badge } from "@/components/ui/badge";

function ManagerCard({ manager }: { manager: Manager }) {
  return (
    <div className="bg-card border border-card-border rounded-xl overflow-hidden hover:border-primary/50 transition-colors flex flex-col">
      <div className="p-4 border-b border-card-border flex items-center justify-between bg-card-border/30">
        <Badge variant="secondary" className="bg-secondary text-secondary-foreground font-mono">
          MANAGER
        </Badge>
      </div>
      <div className="p-4 flex flex-col gap-1">
        <h3 className="font-bold text-lg text-white truncate" title={manager.name}>{manager.name}</h3>
        <p className="text-sm text-primary font-medium">{manager.playStyle}</p>
        <p className="text-xs text-muted-foreground mt-2 line-clamp-2">{manager.description || "Nenhuma descrição disponível."}</p>
        <div className="mt-4 flex flex-wrap gap-1">
          {manager.supportedFormations.map((form: string) => (
            <Badge key={form} variant="outline" className="text-xs border-card-border/60">
              {form}
            </Badge>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Catalogo() {
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 500);

  const { data, isLoading } = useGetCatalog(
    { search: debouncedSearch || undefined },
    {
      query: {
        queryKey: getGetCatalogQueryKey({ search: debouncedSearch || undefined }),
      }
    }
  );

  return (
    <div className="p-8 max-w-7xl mx-auto w-full space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Catálogo</h1>
          <p className="text-muted-foreground">Busque jogadores e gerentes em nossa base de dados completa.</p>
        </div>
        <div className="relative w-full md:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input 
            placeholder="Buscar por nome..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-card border-card-border focus-visible:ring-primary"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="h-72 bg-card border border-card-border rounded-xl animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-8">
          {data?.players && data.players.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                Jogadores <Badge variant="secondary" className="ml-2">{data.players.length}</Badge>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
                {data.players.map(player => (
                  <PlayerApoloCard key={`p-${player.id}`} player={player} />
                ))}
              </div>
            </div>
          )}

          {data?.managers && data.managers.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-xl font-bold text-white flex items-center gap-2 mt-8">
                Gerentes <Badge variant="secondary" className="ml-2">{data.managers.length}</Badge>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
                {data.managers.map(manager => (
                  <ManagerCard key={`m-${manager.id}`} manager={manager} />
                ))}
              </div>
            </div>
          )}

          {(!data?.players?.length && !data?.managers?.length) && (
            <div className="py-20 text-center border border-dashed border-card-border rounded-xl bg-card/50">
              <p className="text-muted-foreground">Nenhum resultado encontrado para "{search}"</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
