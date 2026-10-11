# Guardião

Aplicativo Expo para controle de honorários e pagamentos parcelados de contratos jurídicos. Os dados são armazenados em PostgreSQL e acessados pelo app por meio da API Node.js em `../guardiao-api`.

## Iniciar o PostgreSQL e a API

Com Docker Compose, inicie o PostgreSQL local:

```bash
cd ../guardiao-api
docker compose up -d db
```

Ou crie um banco e um usuário no PostgreSQL existente. Depois, configure e inicie a API:

```bash
cd ../guardiao-api
npm install
cp .env.example .env
```

Edite o `.env` da API com a URL real do PostgreSQL e rode:

```bash
npm run dev
```

A API cria as tabelas relacionais `contracts` e `contract_installments` ao iniciar. Ela migra os registros da tabela legada `guardiao_cases` para as novas tabelas e a remove após a migração. `GET /health` verifica a conexão com o banco.

## Iniciar o app

Em outro terminal, na pasta `guardiao`:

```bash
npm install
cp .env.example .env
```

Configure `EXPO_PUBLIC_API_URL` em `.env` conforme o ambiente:

- iOS Simulator: `http://localhost:3001`
- Emulador Android: `http://10.0.2.2:3001`
- Celular físico: `http://IP-LOCAL-DO-COMPUTADOR:3001`, com ambos na mesma rede

Inicie o Expo:

```bash
npx expo start
```

O app busca os contratos ao iniciar e grava alterações pela API. As operações atuais de cadastro, edição, parcelas, pagamentos, arquivamento e exclusão continuam disponíveis.

## Contas e autenticação

O primeiro acesso permite criar conta ou entrar com e-mail e senha, recuperar a senha por link e, após configurar OAuth, continuar com Google. Cada contrato é associado à conta autenticada. Na API, defina `AUTH_TOKEN_SECRET`; para o Google, configure `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID` e `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` no app e os mesmos IDs em `GOOGLE_CLIENT_IDS` na API. O retorno OAuth nativo exige uma development build com o esquema `guardiao` (não funciona no Expo Go).

Para envio de links de recuperação em produção, configure `RESEND_API_KEY`, `AUTH_EMAIL_FROM` e `APP_WEB_URL` na API. Sem Resend, o link é impresso no terminal em ambiente de desenvolvimento.

## API

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/google`: criam sessão.
- `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`: recuperação de acesso.
- `GET /api/auth/me`: retorna o usuário autenticado.
- `GET /api/contracts`: lista os contratos e suas parcelas na ordem atual do app.
- `PUT /api/contracts`: substitui contratos e parcelas enviados, em uma transação PostgreSQL.
- `GET /health`: informa se a API consegue consultar o PostgreSQL.

## O que está implementado

- Painel com valores previstos, parcelas atrasadas, pagamentos confirmados e próximos vencimentos.
- Cadastro e edição de contratos, busca, filtros, detalhes e arquivamento.
- Parcelas geradas em centavos, com divisão exata e ajuste correto para meses curtos e anos bissextos.
- Confirmação e desfazimento de pagamentos, preservando o histórico ao editar o cronograma.
- Persistência centralizada em PostgreSQL via API Node.js.
- Lembretes locais no iOS e Android às 09:00 para até 60 parcelas futuras sem pagamento.

## Segurança

As rotas de contratos exigem token de sessão; senhas são armazenadas com scrypt e os tokens de sessão ficam no SecureStore do dispositivo. Em hospedagem PostgreSQL que exija TLS, defina `DATABASE_SSL=true` na API.

## Verificações

```bash
node scripts/finance-check.mjs
npx tsc --noEmit
npx expo lint
```
