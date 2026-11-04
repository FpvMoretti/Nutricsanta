# NutriSanta

Plataforma nutricional (Faculdade Santa Casa + Mercado Sonda), com banco de dados em JSON.

## Estrutura

```
index.html      área interna (login, dashboard, revisão, rastreabilidade)
cliente.html    página pública aberta pelo QR Code (cliente.html?produto=ID)
styles.css      estilos
db.js           camada do banco de dados (lê, salva, exporta e restaura JSON)
app.js          lógica da interface
data/
  produtos.json     alimentos aprovados
  receitas.json     receitas aprovadas
  submissoes.json   envios pendentes de revisão
  historico.json    registro de ações (RN04 e RN07)
  usuarios.json     contas de acesso (senha guardada como hash SHA-256)
vendor/qrcode.js    biblioteca que gera os QR Codes
```

## Como o banco funciona

1. Os dados iniciais ficam nos arquivos de `data/`.
2. Na área interna, as alterações são salvas no `localStorage` do navegador.
3. A página pública (`cliente.html`) lê **somente** os arquivos de `data/`
   (só aparece o que foi publicado).

## Como rodar

Use um servidor (GitHub Pages ou a extensão **Live Server** do VS Code).
Abrir o `index.html` com duplo clique não funciona, porque o navegador
bloqueia a leitura dos arquivos JSON.

## Como publicar as alterações

Não há exportação pela tela (de propósito). Quem mantém o projeto edita os
arquivos de `data/` diretamente no GitHub e faz o commit. O botão
**Restaurar dados originais** apaga as alterações locais e volta aos
arquivos de `data/`.

## Limitações do protótipo

- Não há servidor: o banco real fica no navegador de quem usa.
- O `localStorage` tem limite de cerca de 5 MB (fotos enviadas pelo
  dispositivo ocupam bastante espaço).
- O login confere e-mail e senha (hash) em `data/usuarios.json`, mas roda no navegador: serve para a aula, não protege dados reais.

## Contas de teste

| Perfil | E-mail | Senha |
|---|---|---|
| Aluno | aluno@nutrisanta.com | aluno123 |
| Professor | professor@nutrisanta.com | prof123 |
| Responsável Sonda | sonda@nutrisanta.com | sonda123 |
