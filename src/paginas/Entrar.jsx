import React, { useState } from 'react';
import { supabase, mensagemErro } from '../lib/supabase.js';

export default function Entrar() {
  const [erro, setErro] = useState(null);
  const [a, setA] = useState(false);

  async function microsoft() {
    setA(true);
    setErro(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'azure',
      options: { scopes: 'email openid profile', redirectTo: window.location.origin + window.location.pathname },
    });
    if (error) { setErro(mensagemErro(error)); setA(false); }
  }

  return (
    <div className="centro" style={{ background: 'var(--verde-noite)' }}>
      <div className="cartao" style={{ width: 'min(420px, 100%)', display: 'flex', flexDirection: 'column', gap: 16, padding: 28 }}>
        <img src="./logo.svg" alt="We Garden" style={{ width: 210, height: 'auto', alignSelf: 'flex-start', marginBottom: 4 }} />
        <h1>Plataforma de manutenções</h1>
        <p className="mudo" style={{ margin: 0 }}>Entrada para o escritório, a direção e o diretor de manutenções, com a conta Microsoft da empresa.</p>
        <button className="btn prim grande" onClick={microsoft} disabled={a}>
          <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true"><rect width="10" height="10" fill="#F25022"/><rect x="11" width="10" height="10" fill="#7FBA00"/><rect y="11" width="10" height="10" fill="#00A4EF"/><rect x="11" y="11" width="10" height="10" fill="#FFB900"/></svg>
          {a ? 'A abrir a Microsoft…' : 'Entrar com Microsoft 365'}
        </button>
        {erro && <div className="erro-caixa">{erro}</div>}
        <p className="mudo" style={{ margin: 0, fontSize: 13 }}>Chefes de equipa não precisam de conta: abrem o link da sua equipa no telemóvel.</p>
      </div>
    </div>
  );
}
