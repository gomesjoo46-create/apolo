import React from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Player } from "@workspace/api-client-react";

export function OverallBadge({ overall, className }: { overall: number; className?: string }) {
  let colorClass = "bg-blue-500/20 text-blue-500 border-blue-500/30";
  if (overall >= 90) colorClass = "bg-amber-500/20 text-amber-500 border-amber-500/30";
  else if (overall >= 85) colorClass = "bg-primary/20 text-primary border-primary/30";
  else if (overall < 80) colorClass = "bg-gray-500/20 text-gray-400 border-gray-500/30";

  return (
    <Badge variant="outline" className={cn("font-mono font-bold", colorClass, className)}>
      {overall}
    </Badge>
  );
}

export function PlayerCard({ player }: { player: Player }) {
  return (
    <div className="bg-card border border-card-border rounded-xl overflow-hidden hover:border-primary/50 transition-colors flex flex-col">
      <div className="p-4 border-b border-card-border flex items-center justify-between bg-card-border/30">
        <Badge variant="secondary" className="bg-secondary text-secondary-foreground font-mono">
          {player.position}
        </Badge>
        <OverallBadge overall={player.overall} className="text-lg px-2 py-0" />
      </div>
      <div className="p-4 flex flex-col gap-1">
        <h3 className="font-bold text-lg text-white truncate" title={player.name}>{player.name}</h3>
        <p className="text-sm text-muted-foreground truncate" title={player.club}>{player.club}</p>
        <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
          <div className="flex justify-between">
            <span className="text-muted-foreground">PAC</span>
            <span className="font-mono text-white">{player.pace || '-'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">SHO</span>
            <span className="font-mono text-white">{player.shooting || '-'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">PAS</span>
            <span className="font-mono text-white">{player.passing || '-'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">DRI</span>
            <span className="font-mono text-white">{player.dribbling || '-'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">DEF</span>
            <span className="font-mono text-white">{player.defending || '-'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">PHY</span>
            <span className="font-mono text-white">{player.physical || '-'}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
