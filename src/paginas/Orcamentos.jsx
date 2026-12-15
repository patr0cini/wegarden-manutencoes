import React from 'react';

// a app de orçamentos (simulador, proposta e PDF) corre numa página própria, com a sessão da plataforma
export default function Orcamentos({ verComo }) {
  const src = './orcamentos.html' + (verComo ? '#ver=' + verComo : '');
  return <iframe key={src} className="orcamentos-quadro" src={src} title="Orçamentos de manutenção" />;
}
