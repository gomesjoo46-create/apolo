import React from "react";
import { BookA } from "lucide-react";

const DICTIONARY = [
  {
    category: "Atributos Principais",
    terms: [
      { term: "PAC (Pace)", def: "Velocidade e Aceleração do jogador. Fundamental para atacantes e pontas." },
      { term: "SHO (Shooting)", def: "Capacidade de finalização, precisão de chute e força do arremate." },
      { term: "PAS (Passing)", def: "Precisão em passes curtos, longos, cruzamentos e visão de jogo." },
      { term: "DRI (Dribbling)", def: "Agilidade, controle de bola, equilíbrio e capacidade de drible." },
      { term: "DEF (Defending)", def: "Desarme, interceptação, marcação e noção defensiva." },
      { term: "PHY (Physical)", def: "Força, impulsão, resistência e agressividade física." },
    ]
  },
  {
    category: "Posições em Campo",
    terms: [
      { term: "CF (Center Forward)", def: "Centroavante, a referência no ataque." },
      { term: "SS (Second Striker)", def: "Segundo atacante, joga ligeiramente recuado do CF." },
      { term: "LWF / RWF", def: "Pontas Esquerda e Direita. Velocidade e cruzamentos." },
      { term: "AMF (Attacking Mid)", def: "Meia Atacante, o criador de jogadas." },
      { term: "CMF (Center Mid)", def: "Meia Central, o motor do time (Box-to-box)." },
      { term: "DMF (Defensive Mid)", def: "Volante de contenção." },
      { term: "CB (Center Back)", def: "Zagueiro central." },
      { term: "LB / RB", def: "Lateral Esquerdo / Direito." },
      { term: "GK (Goalkeeper)", def: "Goleiro." },
    ]
  },
  {
    category: "Táticas e Estilos",
    terms: [
      { term: "Possession Game", def: "Estilo focado em manter a bola com passes curtos, avançando em bloco." },
      { term: "Quick Counter", def: "Contra-ataque rápido. Jogadores disparam para frente ao recuperar a bola." },
      { term: "Long Ball Counter", def: "Contra-ataque com passes longos buscando os atacantes diretamente." },
      { term: "Out Wide", def: "Foco em jogar pelas pontas e cruzar bolas para a área." },
      { term: "Team Chemistry", def: "O nível de entrosamento do time, afetado pelas posições e estilo do gerente." },
    ]
  }
];

export default function Dicionario() {
  return (
    <div className="p-8 max-w-5xl mx-auto w-full space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2 flex items-center gap-3">
          <BookA className="w-8 h-8 text-primary" />
          Dicionário APOLO
        </h1>
        <p className="text-muted-foreground">O glossário definitivo dos termos técnicos e atributos do eFootball 2026.</p>
      </div>

      <div className="space-y-12">
        {DICTIONARY.map((section, idx) => (
          <div key={idx} className="space-y-4">
            <h2 className="text-xl font-bold text-white border-b border-card-border pb-2 inline-block pr-8">
              {section.category}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {section.terms.map((item, i) => (
                <div key={i} className="bg-card border border-card-border rounded-lg p-4 hover:border-primary/30 transition-colors">
                  <h3 className="font-bold text-primary font-mono mb-1">{item.term}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{item.def}</p>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
