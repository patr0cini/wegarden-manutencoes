# Plataforma de Manutenções We Garden

Substitui o Teamup + Forms + Excel de manutenções.

Endereço: https://manutencoes.wegarden.pt (CNAME no DNS da mycloud/makeitsimple para patr0cini.github.io).

- **Escritório, direção e diretor de manutenções**: entram com a conta Microsoft 365.
  Planeamento semanal por equipa, intervenções com repetição (como no Teamup),
  fichas de jardim com histórico, equipas e links, registos (exportáveis para Excel).
- **Chefes de equipa**: abrem o link da sua equipa no telemóvel (sem conta),
  veem os jardins do dia e registam a visita (quem esteve, horas, trabalhos, notas).
  Sem rede, o registo fica guardado no telemóvel e é enviado depois.

## Técnica

- React + Vite, site estático no GitHub Pages (publicado automaticamente a cada push para `main`). Rotas com `#`.
- Supabase (projeto `bvliapasxiamzaulnxnh`): tabelas `mnt_*` com RLS.
  Os chefes de equipa só acedem através das funções `mnt_link_dados` e `mnt_link_registar`.
- Repetições em RFC 5545 (RRULE), as mesmas regras do Teamup. Horas guardadas em hora local de Lisboa.
- `npm test` compara a expansão das repetições com as datas reais do Teamup.
- SQL do esquema em `supabase/`.

## Desenvolvimento

```
npm install
npm run dev
npm test
```
