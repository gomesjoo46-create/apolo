import React, { useState } from "react";
import { useGetPlayers, getGetPlayersQueryKey, useGetTopPlayers, getGetTopPlayersQueryKey } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { PlayerApoloCard } from "@/components/ApoloCard";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { motion } from "framer-motion";

export default function Jogadores() {
  const [search, setSearch] = useState("");
  const [position, setPosition] = useState("ALL");
  const debouncedSearch = useDebounce(search, 500);

  const { data: topPlayers } = useGetTopPlayers(
    { limit: 5 },
    { query: { queryKey: getGetTopPlayersQueryKey({ limit: 5 }) } }
  );

  const params = {
    search: debouncedSearch || undefined,
    position: position === "ALL" ? undefined : position,
  };

  const { data, isLoading } = useGetPlayers(params, {
    query: {
      queryKey: getGetPlayersQueryKey(params)
    }
  });

  return (
    <div className="p-8 max-w-7xl mx-auto w-full space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Jogadores</h1>
        <p className="text-muted-foreground">Explore, filtre e descubra os melhores jogadores do mundo.</p>
      </div>

      {topPlayers && topPlayers.length > 0 && !search && position === "ALL" && (
        <div className="space-y-4">
          <h2 className="text-xl font-bold text-primary flex items-center gap-2">
            Top Jogadores
          </h2>
          <ScrollArea className="w-full pb-4">
            <div className="flex w-max space-x-4">
              {topPlayers.map((player) => (
                <div key={player.id} className="w-[200px]">
                  <PlayerApoloCard player={player} />
                </div>
              ))}
            </div>
            <ScrollBar orientation="horizontal" className="h-2" />
          </ScrollArea>
        </div>
      )}

      <div className="bg-card border border-card-border p-4 rounded-xl flex flex-col md:flex-row gap-4 items-center">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input 
            placeholder="Buscar por nome ou clube..." 
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-background border-card-border focus-visible:ring-primary"
          />
        </div>
        <Select value={position} onValueChange={setPosition}>
          <SelectTrigger className="w-full md:w-[180px] bg-background border-card-border">
            <SelectValue placeholder="Posição" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">Todas Posições</SelectItem>
            <SelectItem value="CF">CF</SelectItem>
            <SelectItem value="SS">SS</SelectItem>
            <SelectItem value="LWF">LWF</SelectItem>
            <SelectItem value="RWF">RWF</SelectItem>
            <SelectItem value="AMF">AMF</SelectItem>
            <SelectItem value="CMF">CMF</SelectItem>
            <SelectItem value="LMF">LMF</SelectItem>
            <SelectItem value="RMF">RMF</SelectItem>
            <SelectItem value="DMF">DMF</SelectItem>
            <SelectItem value="CB">CB</SelectItem>
            <SelectItem value="LB">LB</SelectItem>
            <SelectItem value="RB">RB</SelectItem>
            <SelectItem value="GK">GK</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="h-72 bg-card border border-card-border rounded-xl animate-pulse" />
          ))}
        </div>
      ) : data?.players && data.players.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
          {data.players.map((player) => (
            <motion.div key={player.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <PlayerApoloCard player={player} />
            </motion.div>
          ))}
        </div>
      ) : (
        <div className="py-20 text-center border border-dashed border-card-border rounded-xl bg-card/50">
          <p className="text-muted-foreground">Nenhum jogador encontrado com os filtros atuais.</p>
        </div>
      )}
    </div>
  );
}
