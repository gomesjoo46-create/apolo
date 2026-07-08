import React from "react";
import { useGetPlayerStats } from "@workspace/api-client-react";
import { Target, Users, ShieldAlert, LineChart } from "lucide-react";
import { Link } from "wouter";
import { motion } from "framer-motion";

export default function Home() {
  const { data: stats, isLoading } = useGetPlayerStats({
    query: {
      queryKey: ["/api/players/stats"]
    }
  });

  return (
    <div className="p-8 max-w-7xl mx-auto w-full space-y-8">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative overflow-hidden rounded-2xl bg-card border border-card-border p-8 md:p-12"
      >
        <div className="absolute top-0 right-0 -mr-20 -mt-20 w-64 h-64 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 max-w-2xl space-y-4">
          <h1 className="text-4xl md:text-5xl font-bold tracking-tight text-white">
            Domine o eFootball com <span className="text-primary">Precisão Analítica</span>
          </h1>
          <p className="text-lg text-muted-foreground">
            A plataforma definitiva de inteligência esportiva para jogadores competitivos de eFootball 2026. Analise cartas, compare atributos e construa o time perfeito.
          </p>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <motion.div 
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
          className="bg-card border border-card-border rounded-xl p-6 flex items-center gap-4"
        >
          <div className="p-3 bg-primary/10 text-primary rounded-lg">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-medium text-muted-foreground">Total de Jogadores</p>
            <h3 className="text-2xl font-bold text-white">
              {isLoading ? "..." : stats?.total || 0}
            </h3>
          </div>
        </motion.div>
        
        <motion.div 
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
          className="bg-card border border-card-border rounded-xl p-6 flex items-center gap-4"
        >
          <div className="p-3 bg-primary/10 text-primary rounded-lg">
            <Target className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-medium text-muted-foreground">Overall Médio</p>
            <h3 className="text-2xl font-bold text-white">
              {isLoading ? "..." : Math.round(stats?.avgOverall || 0)}
            </h3>
          </div>
        </motion.div>

        <motion.div 
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
          className="bg-card border border-card-border rounded-xl p-6 flex items-center gap-4"
        >
          <div className="p-3 bg-primary/10 text-primary rounded-lg">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-medium text-muted-foreground">Banco de Dados</p>
            <h3 className="text-2xl font-bold text-primary">Atualizado</h3>
          </div>
        </motion.div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Link href="/formacoes" className="block group">
          <div className="h-full bg-card border border-card-border rounded-xl p-6 hover:border-primary/50 transition-all duration-300">
            <ShieldAlert className="w-8 h-8 text-primary mb-4" />
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-primary transition-colors">Defesa Impenetrável</h3>
            <p className="text-sm text-muted-foreground">
              Explore as melhores formações táticas para garantir solidez defensiva e contra-ataques letais.
            </p>
          </div>
        </Link>
        
        <Link href="/gerentes" className="block group">
          <div className="h-full bg-card border border-card-border rounded-xl p-6 hover:border-primary/50 transition-all duration-300">
            <Users className="w-8 h-8 text-primary mb-4" />
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-primary transition-colors">Sinergia de Gerentes</h3>
            <p className="text-sm text-muted-foreground">
              Encontre o treinador perfeito para o seu estilo de jogo e maximize a química da sua equipe.
            </p>
          </div>
        </Link>
        
        <Link href="/comparador" className="block group">
          <div className="h-full bg-card border border-card-border rounded-xl p-6 hover:border-primary/50 transition-all duration-300">
            <LineChart className="w-8 h-8 text-primary mb-4" />
            <h3 className="text-xl font-bold text-white mb-2 group-hover:text-primary transition-colors">IA Analítica</h3>
            <p className="text-sm text-muted-foreground">
              Compare atributos milimétricos entre jogadores para tomar decisões precisas sobre quem escalar.
            </p>
          </div>
        </Link>
      </div>
    </div>
  );
}
