
# 🏏 Krikbuzz Live

**An always-live, real-time cricket experience powered by a continuous ball simulator, live WebSocket updates, fan predictions, AI match assistance and interactive chat.**

🌐 **Live Application:** https://krikbuzz-live-quii.vercel.app

📦 **GitHub Repository:** https://github.com/Balasubramanian1503/krikbuzz-live

---

## 🚀 Project Overview

Krikbuzz Live is a mobile-first cricket application designed to deliver a continuous live match experience.

The application uses a server-side cricket simulator that automatically generates ball-by-ball events for a demo match. Once a match completes, a new match cycle starts automatically while preserving previous match history.

Fans can follow live scores, view ball-by-ball commentary, predict over outcomes, interact through live chat and ask questions using an AI-powered match assistant.

---

## ✨ Key Features

### 1. Always-Live Demo Match
- Automatically generates a cricket delivery approximately every 2.5 seconds.
- Supports two innings and match completion.
- Automatically starts a new cycle after a match completes.
- Preserves previous match history.
- Uses globally increasing ball sequence numbers.

### 2. Live Scoreboard
- Real-time runs, wickets and overs.
- Ball-by-ball updates.
- Extras and run-rate calculations.
- Innings and target information.
- Live match statistics.

### 3. Authentication and Authorization
- Fan and Admin accounts.
- JWT-based authentication.
- Password hashing using bcrypt.
- Role-based access control.
- Protected admin simulation endpoint.

### 4. Fan Predictions
- Predict the next over's run bucket:
  - 0–5 runs
  - 6–10 runs
  - 11+ runs
- One prediction per fan per innings and over.
- Predictions lock when the over starts.
- Points:
  - Exact prediction: 10 points.
  - Adjacent bucket: 3 points.
  - Otherwise: 0 points.
- Live leaderboard.

### 5. Real-Time Chat
- Live messaging using Socket.IO.
- Five messages per ten seconds per account.
- Content moderation.
- Message history.

### 6. AI Match Assistant
- Answers supported match-related questions.
- Uses recorded match data and database aggregates for numeric match facts.
- Provides AI-generated commentary based on delivery facts.
- Refuses unsupported questions instead of inventing match information.

### 7. Reconnect and Replay
- Replays missed deliveries after reconnection.
- Maintains ascending ball sequence order.
- Prevents duplicate deliveries.
- Supports live updates while replaying missed events.

---

## 🛠️ Technology Stack

| Area | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | PostgreSQL |
| ORM | Prisma |
| Real-time | Socket.IO |
| Authentication | JWT, bcrypt |
| Validation | Zod |
| Security | Helmet, CORS, Express Rate Limit |
| AI | Gemini-compatible LLM integration |
| Deployment | Vercel, Render |

---

## 🏗️ Architecture

```text
              Fans / Admins
                    |
                    v
          React + Vite Frontend
                 Vercel
                    |
          REST API + Socket.IO
                    |
                    v
          Node.js + Express API
                  Render
                    |
        +-----------+-----------+
        |           |           |
        v           v           v
    PostgreSQL   Simulator   AI Assistant
      Prisma     (2.5 sec)    Gemini
        |
        v
   Match Data
   Users
   Predictions
   Chat Messages
   Ball History
```

---

## 🔄 How the Application Works

1. A user opens Krikbuzz Live.
2. The frontend communicates with the backend using REST APIs.
3. Users authenticate using their email and password.
4. The backend generates and verifies JWT tokens.
5. The server-side simulator generates a delivery approximately every 2.5 seconds.
6. Each delivery is stored in PostgreSQL with an increasing sequence number.
7. Socket.IO broadcasts new deliveries to connected clients.
8. The frontend updates the scoreboard without refreshing.
9. Fans submit predictions and participate in chat.
10. The AI assistant answers supported questions using recorded match information.
11. When a match completes, the simulator automatically starts a new cycle.

---

## 🌐 Live Deployment

| Component | Platform |
|---|---|
| Frontend | Vercel |
| Backend | Render |
| Database | Render PostgreSQL |

**Live Website:**  
https://krikbuzz-live-quii.vercel.app

**Backend Health:**  
https://krikbuzz-api-nmgp.onrender.com/api/health

---

## 🔐 Demo Login Credentials

### Admin Account

- Email: `admin@krikbuzz.local`
- Password: `DemoAdmin!2026`

### Fan Account

- Email: `fan@krikbuzz.local`
- Password: `DemoFan!2026`

These are demonstration credentials. Do not reuse them for real accounts or production administration.

---

## ⚙️ Local Installation and Setup

### Prerequisites

- Node.js 20+
- npm
- PostgreSQL 15+

### 1. Clone the repository

```bash
git clone https://github.com/Balasubramanian1503/krikbuzz-live.git

cd krikbuzz-live
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Copy the example environment file:

```bash
```

Windows PowerShell:

```powershell
Copy-Item api/.env.example api/.env
```

Configure `api/.env`:

```env
DATABASE_URL="postgresql://postgres:password@localhost:5432/krikbuzz?schema=public"
JWT_SECRET="replace-with-a-long-random-secret-at-least-32-characters"
CLIENT_ORIGIN="http://localhost:5173"
PORT=4000
GEMINI_API_KEY=""
```

Use your own local PostgreSQL credentials.

### 4. Generate Prisma Client

```bash
npm run db:generate
```

### 5. Synchronize database schema

```bash
npm run db:push
```

### 6. Seed demo data

```bash
npm run db:seed
```

### 7. Start the application

```bash
npm run dev
```

Frontend: http://localhost:5173

Backend: http://localhost:4000

---

## 🔌 API Endpoints

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/signup` | Register a new user |
| POST | `/api/auth/login` | Authenticate user |

### Matches

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/matches` | List matches |
| GET | `/api/matches/:id/balls?since=N` | Retrieve ball history |
| GET | `/api/matches/:id/score` | Get scoreboard |

### Predictions

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/matches/:id/predictions` | Submit prediction |
| GET | `/api/matches/:id/leaderboard` | View leaderboard |

### Chat and AI

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/matches/:id/chat` | Send chat message |
| GET | `/api/matches/:id/chat` | Retrieve chat history |
| POST | `/api/matches/:id/ask` | Ask AI match assistant |

### Administration and Health

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | API health check |
| POST | `/api/matches/:id/simulate` | Admin-only simulation endpoint |

### WebSocket

```text
/ws?matchId=demo&since=0
```

The Socket.IO connection delivers live ball events and supports reconnect replay.

---

## 🔒 Security

- Passwords are hashed using bcrypt.
- JWT authentication protects user-specific endpoints.
- Server-side role authorization separates Fans and Admins.
- Zod validates incoming request data.
- Helmet provides HTTP security headers.
- CORS restricts browser origins.
- Rate limiting protects API and chat endpoints.
- Database queries use Prisma.

Never commit `.env` files, database URLs or private API keys.

---

## 🧪 Testing

Backend test command:

```bash
npm test -w api
```

Build commands:

```bash
npm run build -w api
npm run build -w web
```

### Verified results

- Backend build: Passed.
- Frontend build: Passed.
- API tests: 16/16 passed.
- Fan authentication: Verified.
- Admin authentication: Verified.
- Predictions: Verified.
- AI assistant: Verified.
- Match statistics: Verified.
- Real-time chat across two sessions: Verified.
- Automatic demo restart: Verified.

---

## 📈 Future Improvements

- Redis Pub/Sub for horizontal scaling.
- Dedicated simulator worker for multiple API instances.
- Progressive Web App support.
- Push notifications for wickets.
- Advanced match analytics.
- Improved load testing and monitoring.

---

## 👨‍💻 Developer

**Balasubramanian V**

GitHub: https://github.com/Balasubramanian1503

LinkedIn: https://www.linkedin.com/in/bala-subramanian55/

---

## 📄 License

This project was developed as a hackathon project.
