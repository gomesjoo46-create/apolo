import React from "react";
import { Link, useLocation } from "wouter";
import {
  LayoutDashboard,
  Users,
  UserCheck,
  UserCog,
  LineChart,
  IdCard,
  Target,
  Scale,
  BookA,
  Settings,
  ShieldAlert,
  Lightbulb,
  MessageSquarePlus,
  Instagram,
  Search,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { path: "/", label: "Início", icon: LayoutDashboard },
  { path: "/catalogo", label: "Catálogo", icon: Users },
  { path: "/jogadores", label: "Jogadores", icon: UserCheck },
  { path: "/gerentes", label: "Gerentes", icon: UserCog },
  { path: "/analise", label: "Análise de Time", icon: LineChart },
  { path: "/ficha", label: "Ficha Personalizada", icon: IdCard },
  { path: "/formacoes", label: "Formações Táticas", icon: Target },
  { path: "/tatica", label: "Informação Tática", icon: Search },
  { path: "/comparador", label: "Comparador", icon: Scale },
  { path: "/dicionario", label: "Dicionário", icon: BookA },
  { path: "/configuracoes", label: "Configurações", icon: Settings },
  { path: "/sugerir", label: "Sugerir Carta", icon: Lightbulb },
  { path: "/feedback", label: "Feedback", icon: MessageSquarePlus },
];

interface SidebarProps {
  /** Called when a navigation item is clicked — used by mobile to close the drawer. */
  onNavigate?: () => void;
}

export function Sidebar({ onNavigate }: SidebarProps) {
  const [location] = useLocation();

  return (
    <div className="w-64 border-r border-sidebar-border bg-sidebar text-sidebar-foreground flex flex-col h-full min-h-screen flex-shrink-0">
      <div className="p-6 flex items-center gap-3">
        <ShieldAlert className="w-8 h-8 text-primary" />
        <span className="font-bold text-xl tracking-tight text-white">APOLO GAMES</span>
      </div>

      <div className="px-4 py-2 flex-1 overflow-y-auto">
        <div className="text-xs font-semibold text-sidebar-foreground/50 tracking-wider uppercase mb-4 ml-2">
          Menu Principal
        </div>
        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const isActive = location === item.path;
            const Icon = item.icon;

            return (
              <Link
                key={item.path}
                href={item.path}
                onClick={onNavigate}
                className={cn(
                  "flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors",
                  isActive
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                )}
              >
                <Icon className={cn("w-5 h-5 flex-shrink-0", isActive ? "text-primary" : "text-sidebar-foreground/50")} />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="p-6 space-y-3">
        {/* Instagram */}
        <a
          href="https://instagram.com/apolo_indiano444"
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2.5 px-3 py-2.5 rounded-md border border-pink-500/30 bg-gradient-to-r from-pink-500/10 to-purple-500/10 hover:from-pink-500/20 hover:to-purple-500/20 transition-colors group"
        >
          <Instagram className="w-4 h-4 text-pink-400 group-hover:text-pink-300 flex-shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-pink-300 group-hover:text-pink-200 leading-tight">@apolo_indiano444</div>
            <div className="text-[10px] text-sidebar-foreground/50 leading-tight">Fale conosco no Instagram</div>
          </div>
        </a>

        {/* Status */}
        <div className="flex items-center gap-2 px-3 py-2 bg-sidebar-accent/30 rounded-md border border-sidebar-border/50">
          <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          <span className="text-xs font-medium text-sidebar-foreground/80 tracking-wide">SISTEMA ONLINE</span>
        </div>
      </div>
    </div>
  );
}
