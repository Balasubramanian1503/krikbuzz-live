

\# 🏏 Krikbuzz Live



\*\*An always-live cricket experience powered by a continuous ball simulator, real-time WebSocket updates, fan predictions, AI match assistance and interactive chat.\*\*



\## 🌐 Live Demo



\- \*\*Frontend:\*\* https://krikbuzz-live-quii.vercel.app

\- \*\*Backend:\*\* https://krikbuzz-api-nmgp.onrender.com

\- \*\*API Health:\*\* https://krikbuzz-api-nmgp.onrender.com/api/health

\- \*\*GitHub:\*\* https://github.com/Balasubramanian1503/krikbuzz-live



\## 🚀 Features



\- \*\*Live Cricket Simulator:\*\* Generates a new ball approximately every 2.5 seconds and automatically starts a new cycle after match completion.

\- \*\*Real-Time Scoreboard:\*\* Updates scores and ball history without refreshing.

\- \*\*WebSocket Replay:\*\* Recovers missed deliveries after reconnection using sequence numbers.

\- \*\*Fan Predictions:\*\* Predict next-over run buckets and earn points.

\- \*\*Leaderboard:\*\* Displays prediction scores.

\- \*\*Interactive Chat:\*\* Authenticated real-time chat with moderation and rate limiting.

\- \*\*AI Match Assistant:\*\* Answers supported questions using recorded match information.

\- \*\*Role-Based Access:\*\* Separate FAN and ADMIN permissions.



\## 🛠️ Technology Stack



| Area | Technologies |

|---|---|

| Frontend | React, TypeScript, Vite, Tailwind CSS |

| Backend | Node.js, Express.js |

| Database | PostgreSQL |

| ORM | Prisma |

| Real-Time | Socket.IO |

| Authentication | JWT, bcrypt |

| Validation | Zod |

| Security | Helmet, CORS, Express Rate Limit |

| AI | Gemini-compatible LLM integration |

| Deployment | Vercel, Render |



\## 🏗️ Architecture



```text

&#x20;            Fans / Admins

&#x20;                  |

&#x20;                  v

&#x20;         React + TypeScript

&#x20;             Frontend

&#x20;              Vercel

&#x20;                  |

&#x20;         REST API + Socket.IO

&#x20;                  |

&#x20;                  v

&#x20;         Node.js + Express

&#x20;              Backend

&#x20;               Render

&#x20;                  |

&#x20;      +-----------+-----------+

&#x20;      |           |           |

&#x20;      v           v           v

&#x20;  PostgreSQL  Simulator   AI Assistant

&#x20;    Prisma    (2.5 sec)    Gemini

&#x20;      |

&#x20;      v

&#x20; Users, Matches, Balls,

&#x20; Predictions and Chat

```



For detailed architecture, database design, workflows and scalability considerations, see \[ARCHITECTURE.md](ARCHITECTURE.md).



\## ⚙️ Local Installation and Setup



\### Prerequisites



\- Node.js 20+

\- npm

\- PostgreSQL 15+



\### 1. Clone the repository



```bash

git clone https://github.com/Balasubramanian1503/krikbuzz-live.git

cd krikbuzz-live

```



\### 2. Install dependencies



```bash

npm install

```



\### 3. Configure environment variables



Create the backend environment file:



```powershell

Copy-Item api/.env.example api/.env

```



Configure `api/.env`:



```env

DATABASE\_URL="postgresql://postgres:password@localhost:5432/krikbuzz?schema=public"

JWT\_SECRET="replace-with-a-long-random-secret-at-least-32-characters"

CLIENT\_ORIGIN="http://localhost:5173"

PORT=4000

GEMINI\_API\_KEY=""

```



Use your own PostgreSQL credentials and a strong random JWT secret.



Create the frontend environment file if needed:



```powershell

Copy-Item web/.env.example web/.env

```



The frontend example contains:



```env

VITE\_API\_URL=http://localhost:4000/api

VITE\_SOCKET\_URL=http://localhost:4000

```



\### 4. Generate Prisma Client



```bash

npm run db:generate

```



\### 5. Synchronize database schema



```bash

npm run db:push

```



\### 6. Seed demo data



```bash

npm run db:seed

```



\### 7. Start the application



```bash

npm run dev

```



\- Frontend: http://localhost:5173

\- Backend: http://localhost:4000



\## 🔌 API Endpoints



\### Authentication



| Method | Endpoint | Description |

|---|---|---|

| POST | `/api/auth/signup` | Register a user |

| POST | `/api/auth/login` | Authenticate a user |



\### Matches



| Method | Endpoint | Description |

|---|---|---|

| GET | `/api/matches` | List matches |

| GET | `/api/matches/:id/balls?since=N` | Retrieve ball history |

| GET | `/api/matches/:id/score` | Get scoreboard |



\### Predictions



| Method | Endpoint | Description |

|---|---|---|

| POST | `/api/matches/:id/predictions` | Submit prediction |

| GET | `/api/matches/:id/leaderboard` | View leaderboard |



\### Chat and AI



| Method | Endpoint | Description |

|---|---|---|

| POST | `/api/matches/:id/chat` | Send chat message |

| GET | `/api/matches/:id/chat` | Retrieve chat history |

| POST | `/api/matches/:id/ask` | Ask AI match assistant |



\### Administration and Health



| Method | Endpoint | Description |

|---|---|---|

| GET | `/api/health` | API health check |

| POST | `/api/matches/:id/simulate` | Admin-only simulation endpoint |



\### WebSocket



```text

/ws?matchId=demo\&since=0

```



Socket.IO delivers live ball events and supports reconnect replay.



\## 🔐 Security



\- Passwords are hashed using bcrypt.

\- JWT authentication protects user-specific endpoints.

\- Server-side authorization separates FAN and ADMIN roles.

\- Zod validates incoming request data.

\- Helmet provides HTTP security headers.

\- CORS restricts permitted browser origins.

\- Rate limiting protects API and chat endpoints.

\- Prisma provides structured database access.

\- Environment files and private credentials are excluded from Git.



\## 🧪 Testing



\### Run backend tests



```bash

npm test -w api

```



\### Build backend



```bash

npm run build -w api

```



\### Build frontend



```bash

npm run build -w web

```



\### Verified results



\- Backend automated tests: \*\*17/17 passed\*\*.

\- Backend TypeScript build: Passed.

\- Frontend TypeScript and Vite build: Passed.

\- Production Fan login: Verified.

\- Production Admin authorization: Verified.

\- Prediction submission: Verified.

\- AI match assistant: Verified.

\- Real-time chat: Verified.

\- Chat moderation: HTTP 422 verified.

\- Chat rate limiting: HTTP 429 verified.

\- WebSocket reconnection and missed-ball replay: Verified.

\- Automatic demo match restart: Verified.



\### Preliminary 50-client load test



| Metric | Result |

|---|---:|

| Clients requested | 50 |

| Clients connected | 50 |

| Connection errors | 0 |

| Ball events received | 600 |

| Unique live sequences | 12 |

| Valid timestamp samples | 47 |

| Preliminary P95 | 8 ms |



\*\*Measurement note:\*\* 553 event timestamps were invalid in this run. The 8 ms P95 is based only on the 47 valid samples and is preliminary. The complete under-one-second P95 requirement has not yet been conclusively verified.



\## 🚀 Deployment



\- Frontend hosted on Vercel.

\- Backend and Socket.IO hosted on Render.

\- PostgreSQL hosted on Render.

\- Production environment variables configured separately from source code.



\## 🔮 Future Improvements



\- Redis Pub/Sub for horizontal WebSocket scaling.

\- Dedicated simulator worker and single-worker coordination.

\- Progressive Web App support.

\- Push notifications for wickets.

\- Advanced match analytics.

\- Improved load testing and monitoring.



\## 👨‍💻 Developer



\*\*Balasubramanian V\*\*



\- GitHub: https://github.com/Balasubramanian1503

\- LinkedIn: https://www.linkedin.com/in/bala-subramanian55/



\## 📄 License



This project was developed as a hackathon project.
