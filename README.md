# Bíblia Comentada

Leitor pessoal da Bíblia para iPhone que funciona sem internet, com destaques, notas e comentários extraídos de livros.

## Instalar no iPhone

1. Abra o endereço do app no Safari.
2. Toque em Compartilhar e em Adicionar à Tela de Início.
3. Abra o app pelo ícone, ainda com internet, e espere a aba Ajustes dizer que ele abre sem internet.

## Dados

Destaques, notas e livros ficam no IndexedDB do aparelho e não são enviados para nenhum servidor. Apagar o app apaga os dados. Use Ajustes, Baixar cópia para guardar um arquivo.

Os resumos dos livros são gerados em outro app e chegam aqui por Restaurar cópia.

### Notas do Claude

O Claude grava em `notas.json` as notas que você dita por voz. Ao abrir com internet, o app busca o arquivo e copia cada nota nova para o aparelho. Depois disso ela é uma nota comum: aparece sem internet, entra na cópia de segurança e pode ser editada ou apagada. Uma nota apagada ou editada no aparelho não volta nem é sobrescrita.

Com repositório e token preenchidos em Ajustes, o arquivo vem de um repositório privado (token do GitHub com acesso só de leitura ao conteúdo desse repositório). Sem eles, vem do `notas.json` deste site, que é público.

```json
{
  "app": "biblia-comentada-notas",
  "v": 1,
  "notas": {
    "jhn-3-16-1": { "b": "JHN", "c": 3, "v": [16], "t": "Texto da nota", "d": 1798412400000, "tr": "blivre" }
  }
}
```

`b` é o código do livro (como em `nucleo.js`), `c` o capítulo, `v` os versículos, `t` o texto, `d` a data em milissegundos e `tr` a tradução. Para corrigir uma nota, mude o texto e aumente `d`.

## Estrutura

| Arquivo | Função |
|---|---|
| `index.html`, `app.js` | Telas |
| `nucleo.js` | Leitor de referências, numeração hebraica e importação de traduções |
| `offline.js` | Armazenamento no aparelho e registro do service worker |
| `sw.js` | Guarda os arquivos para uso sem internet |
| `biblia/`, `kjv/` | Textos da Bíblia Livre e da King James Version, um arquivo por livro |
| `inter/` | Interlinear, com um arquivo por livro (`gen.json`), dicionário (`lex-*.json`) e ocorrências (`oc-*.json`) |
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
