import React, { useEffect, useState } from 'react';
import { supabase, mensagemErro } from './lib/supabase.js';
import { useRota } from './lib/rota.js';
import { ReferenciasProvider } from './lib/referencias.jsx';
import Entrar from './paginas/Entrar.jsx';
import Planeamento from './paginas/Planeamento.jsx';
import Jardins from './paginas/Jardins.jsx';
import Jardim from './paginas/Jardim.jsx';
import Equipas from './paginas/Equipas.jsx';
import Registos from './paginas/Registos.jsx';
import Acessos from './paginas/Acessos.jsx';
import EquipaLink from './paginas/EquipaLink.jsx';
import Lucro from './paginas/Lucro.jsx';
import Alertas, { ContadorAlertas } from './paginas/Alertas.jsx';
import Orcamentos from './paginas/Orcamentos.jsx';
import Historico from './paginas/Historico.jsx';
import Relatorio from './paginas/Relatorio.jsx';
import ProcuraRapida from './componentes/ProcuraRapida.jsx';

const NOMES_PAPEL = { direcao: 'Direção', escritorio: 'Escritório', diretor_manutencoes: 'Diretor de manutenções' };

export default function App() {
  const rota = useRota();
  if (rota.startsWith('/e/')) return <EquipaLink token={rota.slice(3)} />;
  return <Interno rota={rota} />;
}

function Interno({ rota }) {
  const [sessao, setSessao] = useState(undefined);
  const [papelReal, setPapel] = useState(undefined);
  // a direção pode ver os ecrãs como outro perfil (só muda o que aparece; as permissões continuam as da direção)
  const [verComo, setVerComoE] = useState(() => { try { return sessionStorage.getItem('wgm_ver_como') || ''; } catch { return ''; } });
  const setVerComo = (v) => { try { v ? sessionStorage.setItem('wgm_ver_como', v) : sessionStorage.removeItem('wgm_ver_como'); } catch { /* */ } setVerComoE(v); };
  const papel = papelReal === 'direcao' && verComo ? verComo : papelReal;
  const [erro, setErro] = useState(null);
  const [menuAberto, setMenuAberto] = useState(false);
  useEffect(() => setMenuAberto(false), [rota]);
  useEffect(() => { if (verComo && !['/', ''].includes(rota) && ((verComo !== 'direcao' && (rota.startsWith('/acessos') || rota.startsWith('/historico'))) || (verComo === 'diretor_manutencoes' && rota.startsWith('/lucro')) || (verComo === 'escritorio' && rota.startsWith('/orcamentos')))) location.hash = '#/'; }, [verComo, rota]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSessao(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSessao(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!sessao) { setPapel(sessao === null ? null : undefined); return; }
    supabase.rpc('mnt_entrar').then(({ data, error }) => {
      if (error) setErro(mensagemErro(error));
      setPapel(data || null);
      if (data) supabase.rpc('mnt_gerar_plano_anual').then(() => {});
    });
  }, [sessao?.user?.id]);

  if (sessao === undefined || (sessao && papel === undefined)) return <div className="centro mudo">A carregar…</div>;
  if (!sessao) return <Entrar />;
  if (!papel) {
    return (
      <div className="centro">
        <div className="cartao" style={{ maxWidth: 460, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h1>Sem acesso</h1>
          <p className="mudo">A conta {sessao.user.email} ainda não tem acesso à plataforma. Pede à direção para te adicionar em “Acessos”.</p>
          {erro && <div className="erro-caixa">{erro}</div>}
          <button className="btn" onClick={() => supabase.auth.signOut()}>Sair</button>
        </div>
      </div>
    );
  }

  const menu = [
    ['/', 'Planeamento semanal'],
    ['/alertas', 'Alertas'],
    ['/registos', 'Registos das equipas'],
    ['/jardins', 'Clientes e jardins'],
    ['/equipas', 'Equipas, pessoas e férias'],
  ];
  const veValores = papel === 'direcao' || papel === 'escritorio';
  if (veValores) menu.splice(4, 0, ['/lucro', 'Avenças e lucro']);
  const veOrcamentos = papel === 'direcao' || papel === 'diretor_manutencoes';
  if (veOrcamentos) menu.push(['/orcamentos', 'Orçamentos']);
  if (papel === 'direcao') menu.push(['/historico', 'Histórico'], ['/acessos', 'Acessos']);
  const ativo = (c) => (c === '/' ? rota === '/' || rota.startsWith('/planeamento') : rota.startsWith(c) || (c === '/jardins' && rota.startsWith('/relatorio')));

  let pagina = <Planeamento />;
  if (rota.startsWith('/relatorio/')) pagina = <Relatorio key={rota} jardimId={rota.split('/')[2]} mes={rota.split('/')[3]} />;
  else if (rota.startsWith('/jardins/')) pagina = <Jardim id={rota.split('/')[2]} />;
  else if (rota.startsWith('/jardins')) pagina = <Jardins />;
  else if (rota.startsWith('/equipas')) pagina = <Equipas />;
  else if (rota.startsWith('/registos')) pagina = <Registos />;
  else if (rota.startsWith('/alertas')) pagina = <Alertas />;
  else if (rota.startsWith('/acessos') && papel === 'direcao') pagina = <Acessos />;
  else if (rota.startsWith('/historico') && papel === 'direcao') pagina = <Historico />;
  else if (rota.startsWith('/lucro') && veValores) pagina = <Lucro />;
  else if (rota.startsWith('/orcamentos') && veOrcamentos) pagina = <Orcamentos verComo={papel !== papelReal ? papel : ''} />;

  const atual = menu.find(([c]) => ativo(c))?.[1] || '';
  return (
    <ReferenciasProvider papel={papel}>
      <div className="app">
        <header className="barra-movel">
          <img src="./logo-branco.svg" alt="We Garden" />
          <span className="barra-pagina">{atual}</span>
          <button className="barra-botao" onClick={() => setMenuAberto(!menuAberto)} aria-expanded={menuAberto} aria-controls="menu-principal">{menuAberto ? 'Fechar' : <>Menu<ContadorAlertas key={rota} /></>}</button>
        </header>
        <nav id="menu-principal" className={'menu' + (menuAberto ? ' aberto' : '')} aria-label="Menu principal" onClick={(e) => { if (e.target.closest('a')) setMenuAberto(false); }}>
          <div className="marca"><img src="./logo-branco.svg" alt="We Garden" /><span>Manutenções</span></div>
          <ProcuraRapida />
          {menu.map(([c, t]) => (
            <a key={c} href={'#' + c} className={ativo(c) ? 'ativo' : ''} aria-current={ativo(c) ? 'page' : undefined}>{t}{c === '/alertas' && <ContadorAlertas key={rota} />}</a>
          ))}
          <div className="sessao">
            <div><strong style={{ color: '#fff' }}>{NOMES_PAPEL[papel]}</strong>{papel !== papelReal && <span> (a ver como)</span>}</div>
            {papelReal === 'direcao' && (
              <label className="ver-como">Ver como
                <select value={verComo || 'direcao'} onChange={(e) => setVerComo(e.target.value === 'direcao' ? '' : e.target.value)}>
                  {Object.entries(NOMES_PAPEL).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                </select>
              </label>
            )}
            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{sessao.user.email}</div>
            <button onClick={() => supabase.auth.signOut()}>Sair</button>
          </div>
        </nav>
        <main className={'conteudo' + (rota.startsWith('/orcamentos') ? ' conteudo-orc' : '')}>
          {papel !== papelReal && (
            <div className="aviso-caixa ver-como-faixa nao-imprimir">
              <span>Estás a ver a plataforma como <strong>{NOMES_PAPEL[papel]}</strong>: o menu, as páginas e os botões são os desse perfil. O que alterares fica mesmo gravado.</span>
              <button className="btn peq" onClick={() => setVerComo('')}>Voltar à direção</button>
            </div>
          )}
          {pagina}
        </main>
      </div>
    </ReferenciasProvider>
  );
}
