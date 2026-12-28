# Bíblia Comentada

Leitor pessoal da Bíblia para iPhone que funciona sem internet, com destaques, notas e comentários extraídos de livros.

## Instalar no iPhone

1. Abra o endereço do app no Safari.
2. Toque em Compartilhar e em Adicionar à Tela de Início.
3. Abra o app pelo ícone, ainda com internet, e espere a aba Ajustes dizer que ele abre sem internet.

## Dados

Destaques, notas e livros ficam no IndexedDB do aparelho. Só as notas vão também para o Notion, quando o servidor está configurado. Apagar o app apaga os dados. Use Ajustes, Baixar cópia para guardar um arquivo.

Os resumos dos livros são gerados em outro app e chegam aqui por Restaurar cópia.

### Notas no Notion

As notas, as escritas no app e as que o Luiz dita ao Claude, ficam na base Notas da Bíblia do Notion. O app guarda uma cópia no aparelho para funcionar sem internet e, quando tem conexão, envia o que mudou aqui e traz o que mudou lá (novas, editadas e apagadas).

O app não fala direto com o Notion, que não aceita pedidos de páginas web e exige uma chave secreta. Quem fala é um Cloudflare Worker (`servidor/notas.js`), que guarda a chave do Notion e só atende quem manda a chave do app. Em Ajustes, Notas no Notion, ficam o endereço do Worker e a chave do app.

Variáveis do Worker: `NOTION_TOKEN` e `APP_KEY` (segredos), `DATABASE_ID` e `ALLOWED_ORIGIN`. Os valores fixos estão em `servidor/wrangler.toml`.

Na base, cada nota tem Referência, Texto, Livro (código do app, como `JHN`), Capítulo, Versículos (`16,17` ou `16-18`), Data, Origem (App ou Claude), Tradução, Cor e ID no app.

Toda nota destaca seus versículos na cor dela, cinza por padrão. Não existe destaque sem nota: destaques antigos viram notas sem texto, com a mesma cor, na primeira vez que o app abre.

## Estrutura

| Arquivo | Função |
|---|---|
| `index.html`, `app.js` | Telas |
| `nucleo.js` | Leitor de referências, numeração hebraica e importação de traduções |
| `offline.js` | Armazenamento no aparelho e registro do service worker |
| `sw.js` | Guarda os arquivos para uso sem internet |
| `biblia/`, `kjv/` | Textos da Bíblia Livre e da King James Version, um arquivo por livro |
| `inter/` | Interlinear, com um arquivo por livro (`gen.json`), dicionário (`lex-*.json`) e ocorrências (`oc-*.json`) |
| `servidor/` | Worker que liga o app à base de notas do Notion |
| `gerar-sw.py` | Atualiza a lista de arquivos e a versão do `sw.js` |

Depois de mudar qualquer arquivo, rode o comando abaixo. Sem isso, o iPhone continua com a versão antiga.

```bash
python3 gerar-sw.py
```

## Licenças de terceiros

A King James Version, edição de 1769, está em domínio público. O texto em português é da Bíblia Livre (BLIVRE), Copyright © Diego Santos, Mario Sérgio e Marco Teles, fevereiro de 2018, sob a licença Creative Commons Atribuição 4.0. O leitor de PDF é o PDF.js, sob a licença Apache 2.0. As fontes Literata e Figtree usam a SIL Open Font License.

### Interlinear

Texto hebraico, aramaico e grego, transliteração, números de Strong e gramática vêm do [STEPBible-Data](https://stepbible.github.io/STEPBible-Data), de Tyndale House Cambridge e STEPBible.org, sob a licença Creative Commons Atribuição 4.0. Mudanças feitas aqui: formato dos arquivos, códigos gramaticais traduzidos para o português e remoção dos acentos de cantilação do hebraico, divisão silábica do grego calculada pelos acentos e correção de transliterações com letra faltando. A tradução de cada palavra foi gerada por alinhamento estatístico com a Bíblia Livre e pode ter erros.

### Comparar

O grego do Antigo Testamento é a Septuaginta de H. B. Swete, na digitalização de [eliranwong/LXX-Swete-1930](https://github.com/eliranwong/LXX-Swete-1930), distribuída sob a GPL-3.0 (cópia em `cmp/LICENSE-Swete.txt`). O latim é a Vulgata Clementina, em domínio público, obtida de [seven1m/open-bibles](https://github.com/seven1m/open-bibles). Mudanças feitas aqui: texto reunido por versículo, em um arquivo por livro, e pareamento automático com a numeração do app, que pode ter erros.
