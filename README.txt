CINEMA MAX — ficheiros para GitHub + Render

Envia estes três ficheiros para a raiz do repositório GitHub:
- index.html
- server.js
- package.json

No Render cria New + > Web Service e seleciona este repositório.
Build Command: npm install
Start Command: npm start

Em Environment > Environment Variables adiciona:
OMDB_API_KEY = a tua chave OMDb (não a publiques no GitHub).

Depois faz Deploy.
O HTML não pede a chave aos visitantes. O servidor usa a chave configurada no Render.
