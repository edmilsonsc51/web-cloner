# Web Cloner

Extensão de navegador (Chrome / Edge / Brave / qualquer Chromium) que clona o **HTML, CSS e JavaScript** da página atualmente aberta e empacota tudo em um arquivo `.zip` pronto para download.

## Recursos

- Captura o HTML final renderizado (após execução do JS da página).
- Baixa todos os arquivos CSS e JS externos referenciados.
- Preserva `<style>` e `<script>` inline em arquivos separados (`css/inline-*.css`, `js/inline-*.js`).
- Reescreve as referências dentro do HTML para apontar para as cópias locais — basta abrir o `index.html` extraído.
- Opcionalmente, baixa as imagens (`<img src>`).
- Gera um relatório `web-cloner-report.json` com a contagem de recursos e quaisquer falhas (ex.: CORS).

## Instalação (modo desenvolvedor)

1. Clone este repositório:
   ```bash
   git clone https://github.com/edmilsonsc51/web-cloner.git
   ```
2. Abra `chrome://extensions` no navegador.
3. Ative **"Modo do desenvolvedor"** (canto superior direito).
4. Clique em **"Carregar sem compactação"** e selecione a pasta `web-cloner/`.
5. O ícone do Web Cloner aparece na barra de extensões.

## Uso

1. Abra a página que deseja clonar.
2. Clique no ícone do Web Cloner.
3. Escolha o que incluir (HTML, CSS, JS e/ou imagens).
4. Clique em **"Clonar e baixar (.zip)"**.
5. Escolha onde salvar o `.zip` — o conteúdo está organizado assim:
   ```
   web-cloner_<host>_<titulo>_<timestamp>.zip
   ├── index.html
   ├── css/
   │   ├── style.css
   │   └── inline-1.css
   ├── js/
   │   ├── app.js
   │   └── inline-1.js
   ├── images/        (apenas se a opção estiver marcada)
   └── web-cloner-report.json
   ```

## Limitações conhecidas

- Páginas internas do navegador (`chrome://`, `edge://`, `about:`, Chrome Web Store) não podem ser clonadas.
- Recursos protegidos por **CORS** ou autenticação podem falhar no download. Eles ficam listados em `web-cloner-report.json`; o restante do site é baixado normalmente.
- A extensão usa a permissão `<all_urls>` apenas para conseguir buscar os recursos referenciados pela página ativa.

## Privacidade

Tudo acontece localmente no navegador — nenhum dado é enviado para servidores externos. O ZIP é gerado em memória com [JSZip](https://stuk.github.io/jszip/) e entregue pela API `chrome.downloads`.

## Estrutura do projeto

```
web-cloner/
├── manifest.json        # Manifest V3
├── popup.html           # UI da extensão
├── popup.css
├── popup.js             # Orquestra coleta + ZIP + download
├── content.js           # Inventário da página (HTML/CSS/JS/imagens)
├── lib/
│   └── jszip.min.js     # JSZip 3.10.1 (MIT)
├── icons/               # 16/48/128px
└── scripts/
    └── make_icons.py    # Regerar os ícones
```

## Licença

MIT — veja [LICENSE](LICENSE).
