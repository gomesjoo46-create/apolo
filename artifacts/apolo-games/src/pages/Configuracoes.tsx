import React, { useState } from "react";
import { Settings, Moon, Sun, Globe, Bell, Shield } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export default function Configuracoes() {
  const [dark, setDark] = useState(true); // Since app is forced dark for APOLO, this is cosmetic
  const [lang, setLang] = useState("pt-BR");
  const [notifications, setNotifications] = useState(true);

  const handleSave = () => {
    toast.success("Configurações salvas com sucesso!");
  };

  return (
    <div className="p-8 max-w-3xl mx-auto w-full space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white mb-2 flex items-center gap-3">
          <Settings className="w-8 h-8 text-primary" />
          Configurações
        </h1>
        <p className="text-muted-foreground">Gerencie suas preferências de interface e sistema.</p>
      </div>

      <div className="space-y-6">
        <div className="bg-card border border-card-border rounded-xl p-6">
          <h2 className="font-bold text-lg text-white mb-6 flex items-center gap-2">
            <Shield className="w-5 h-5 text-muted-foreground" /> Preferências do Sistema
          </h2>
          
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium text-white">Tema Visual</p>
                <p className="text-sm text-muted-foreground">Alternar entre claro e escuro (Modo APOLO = Escuro)</p>
              </div>
              <div className="flex items-center gap-2">
                <Sun className="w-4 h-4 text-muted-foreground" />
                <Switch checked={dark} onCheckedChange={setDark} className="data-[state=checked]:bg-primary" />
                <Moon className="w-4 h-4 text-white" />
              </div>
            </div>

            <div className="flex items-center justify-between pt-6 border-t border-card-border/50">
              <div>
                <p className="font-medium text-white">Idioma</p>
                <p className="text-sm text-muted-foreground">Idioma da interface analítica</p>
              </div>
              <Select value={lang} onValueChange={setLang}>
                <SelectTrigger className="w-[180px] bg-background border-card-border">
                  <Globe className="w-4 h-4 mr-2 text-muted-foreground" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pt-BR">Português (BR)</SelectItem>
                  <SelectItem value="en-US">English (US)</SelectItem>
                  <SelectItem value="es-ES">Español</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between pt-6 border-t border-card-border/50">
              <div>
                <p className="font-medium text-white">Notificações</p>
                <p className="text-sm text-muted-foreground">Receber alertas sobre atualizações da base de dados</p>
              </div>
              <div className="flex items-center gap-2">
                <Bell className={`w-4 h-4 ${notifications ? "text-primary" : "text-muted-foreground"}`} />
                <Switch checked={notifications} onCheckedChange={setNotifications} className="data-[state=checked]:bg-primary" />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <Button onClick={handleSave} className="font-bold">
            Salvar Alterações
          </Button>
        </div>
      </div>
    </div>
  );
}
