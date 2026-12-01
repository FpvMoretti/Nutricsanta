# NutriSanta

Plataforma nutricional (Faculdade Santa Casa + Mercado Sonda), com banco de dados em JSON.

## Estrutura

```
index.html      área interna (login, dashboard, revisão, rastreabilidade)
cliente.html    página pública aberta pelo QR Code (cliente.html?produto=ID)
styles.css      estilos
db.js           camada do banco de dados (lê, salva, exporta e restaura JSON)
imagens.js      salva as fotos enviadas em images/uploads/ e gera a tabela nutricional em PNG
app.js          lógica da interface
data/
  produtos.json     alimentos aprovados
  receitas.json     receitas aprovadas
  submissoes.json   envios pendentes de revisão
  historico.json    registro de ações (RN04 e RN07)
  usuarios.json     contas de acesso (senha guardada como hash SHA-256)
images/uploads/     fotos enviadas pelo sistema (arquivos .jpg)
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

## Como as fotos são salvas

As fotos enviadas (alimentos e receitas) **não** ficam mais dentro do
`localStorage`. Ao escolher uma imagem, o sistema a reduz (máx. 1200 px, JPEG)
e a salva como arquivo em `images/uploads/`. No banco fica só o caminho, por
exemplo `images/uploads/banana-lx3k9.jpg`.

Existem dois modos:

1. **Pasta conectada (Chrome ou Edge, recomendado):** no menu lateral, clique em
   **Conectar pasta de imagens** e escolha a pasta raiz do projeto (a que tem o
   `index.html`). Depois disso, cada foto é gravada direto em `images/uploads/`.
   Com o Live Server, ela já aparece na hora.
2. **Download (qualquer navegador):** a foto é baixada e você precisa colocar o
   arquivo em `images/uploads/` manualmente.

Para publicar, faça o commit da pasta `images/uploads/` junto com os arquivos
de `data/`. Enquanto o arquivo não estiver na pasta, a prévia funciona só na
sessão atual e, depois de recarregar, aparece a imagem `sem-foto.svg`.

Fotos antigas (guardadas como `data:...` ou links `https://`) continuam
funcionando.

## Tabela nutricional como imagem (PNG)

Cada alimento pode ter a tabela nutricional baixada como imagem, pronta para
compartilhar ou imprimir (inclui nome, categoria, porção, os 11 nutrientes e,
quando existirem, fonte dos dados, lote e validade):

- na lista de alimentos, botão **Baixar tabela** no card;
- na visão do cliente (`cliente.html`), botão **Baixar tabela nutricional (PNG)**,
  ao lado do download do QR Code.

A imagem é gerada no navegador, sem bibliotecas extras. O arquivo baixado se
chama `tabela-nutricional-<nome-do-alimento>.png`.

## Limitações do protótipo

- Não há servidor: o banco real fica no navegador de quem usa.
- O `localStorage` tem limite de cerca de 5 MB, mas agora ele guarda só texto:
  as fotos ficam em arquivos.
- Gravar direto na pasta depende da API de pastas do navegador (Chrome/Edge).
- O login confere e-mail e senha (hash) em `data/usuarios.json`, mas roda no navegador: serve para a aula, não protege dados reais.

## Contas de teste

| Perfil | E-mail | Senha |
|---|---|---|
| Aluno | aluno@nutrisanta.com | aluno123 |
| Professor | professor@nutrisanta.com | prof123 |
| Responsável Sonda | sonda@nutrisanta.com | sonda123 |
