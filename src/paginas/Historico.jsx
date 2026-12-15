import React from 'react';
import ListaHistorico from '../componentes/Historico.jsx';

export default function Historico() {
  return (
    <>
      <div className="topo"><div><div className="sobre">Quem mudou o quê e quando</div><h1>Histórico de alterações</h1></div></div>
      <section className="cartao"><ListaHistorico limite={100} mostrarJardim /></section>
    </>
  );
}
