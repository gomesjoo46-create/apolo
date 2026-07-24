import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { Route, Switch, Router as WouterRouter } from 'wouter';
import InformacaoTatica from "@/pages/InformacaoTatica";
import { useHashLocation } from 'wouter/use-hash-location';
import { Layout } from '@/components/layout/Layout';

// Pages
import Home from '@/pages/Home';
import Catalogo from '@/pages/Catalogo';
import Jogadores from '@/pages/Jogadores';
import Gerentes from '@/pages/Gerentes';
import Analise from '@/pages/Analise';
import Ficha from '@/pages/Ficha';
import Formacoes from '@/pages/Formacoes';
import Comparador from '@/pages/Comparador';
import Dicionario from '@/pages/Dicionario';
import Configuracoes from '@/pages/Configuracoes';
import Admin from '@/pages/Admin';
import SugerirCarta from '@/pages/SugerirCarta';
import Feedback from '@/pages/Feedback';
import { AuthProvider } from '@/context/AuthContext';
import { useAnalytics } from '@/hooks/use-analytics';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function Router() {
  useAnalytics(); // registra page view a cada mudança de rota
  return (
    <Switch>
      {/* Admin route — outside main Layout, no sidebar */}
      <Route path="/admin" component={Admin} />
      <Route>
        <Layout>
          <Switch>
            <Route path="/" component={Home} />
            <Route path="/sugerir" component={SugerirCarta} />
            <Route path="/feedback" component={Feedback} />
            <Route path="/catalogo" component={Catalogo} />
            <Route path="/jogadores" component={Jogadores} />
            <Route path="/gerentes" component={Gerentes} />
            <Route path="/analise" component={Analise} />
            <Route path="/ficha" component={Ficha} />
            <Route path="/formacoes" component={Formacoes} />
            <Route path="/comparador" component={Comparador} />
            <Route path="/dicionario" component={Dicionario} />
            <Route path="/configuracoes" component={Configuracoes} />
            <Route path="/tatica" component={InformacaoTatica} />
            <Route component={NotFound} />
          </Switch>
        </Layout>
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider>
          <WouterRouter hook={useHashLocation}>
            <Router />
          </WouterRouter>
          <Toaster theme="dark" position="top-right" />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
