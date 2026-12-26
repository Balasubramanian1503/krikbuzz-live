
# Krikbuzz Live — System Architecture

## 1. Overview

Krikbuzz Live is a real-time cricket application built using React, Node.js, Express, PostgreSQL, Prisma and Socket.IO.

The application provides an always-live demo cricket match, live scoreboard, ball-by-ball updates, fan predictions, leaderboard, moderated chat and an AI-powered match assistant.

The backend simulator continuously generates deliveries for the demo match. Once a match completes, a new match cycle begins automatically while previous match history remains stored.

## 2. High-Level Architecture

```mermaid
flowchart TD
    U[Fans and Admins] --> F[React Frontend]
    F -->|REST API| B[Express Backend]
    F <-->|Socket.IO /ws| B

    B --> DB[(PostgreSQL)]
    B --> S[Ball Simulator]
    B --> AI[AI Assistant]
    S --> DB
    AI --> DB

    DB --> M[Match Data]
    DB --> P[Predictions]
    DB --> C[Chat Messages]
    DB --> H[Ball History]

    V[Vercel] --> F
    R[Render] --> B
    R --> DB
```

### Deployment components

| Component | Technology | Platform |
|---|---|---|
| Frontend | React, TypeScript, Vite | Vercel |
| Backend | Node.js, Express | Render |
| Database | PostgreSQL | Render |
| Real-time communication | Socket.IO | Render |
| ORM | Prisma | Backend |

## 3. Frontend Architecture

The frontend is developed using React and TypeScript.

Responsibilities:

- Display live match information.
- Display scoreboard and ball history.
- Handle login and registration.
- Allow fans to submit predictions.
- Display leaderboard information.
- Support real-time chat.
- Provide the AI match assistant interface.

### Frontend to backend communication

REST APIs are used for normal application operations.

Socket.IO is used for real-time match updates and chat communication.

Axios is configured with the backend API URL and attaches the JWT token to authenticated requests.

Production environment variables:

```env
VITE_API_URL=https://krikbuzz-api-nmgp.onrender.com/api
VITE_SOCKET_URL=https://krikbuzz-api-nmgp.onrender.com
```

## 4. Backend Architecture

The backend uses Node.js and Express.

Responsibilities:

- User authentication and authorization.
- Match and scoreboard operations.
- Ball simulation.
- Prediction processing and scoring.
- Chat validation and moderation.
- AI commentary and match questions.
- Socket.IO event broadcasting.

The backend is the source of truth for match state and application data.

## 5. Database Design

PostgreSQL stores application data, and Prisma provides database access.

### Main data entities

| Entity | Responsibility |
|---|---|
| User | User identity, password hash and role |
| Match | Match details and current cycle |
| Ball | Persisted ball-by-ball deliveries |
| Prediction | Fan predictions and earned points |
| ChatMessage | User chat messages |

### Relationships

```mermaid
erDiagram
    User ||--o{ Prediction : submits
    User ||--o{ ChatMessage : sends
    Match ||--o{ Ball : contains
    Match ||--o{ Prediction : receives
    Match ||--o{ ChatMessage : contains

    User {
        string id
        string email
        string name
        string passwordHash
        enum role
    }

    Match {
        string id
        string title
        string teamA
        string teamB
        string status
        int currentCycle
    }

    Ball {
        string id
        string matchId
        int cycle
        int seq
        int innings
        int over
        int ball
        int runs
        int extras
        int wickets
    }

    Prediction {
        string id
        string userId
        string matchId
        int cycle
        int innings
        int over
        enum bucket
        int points
    }

    ChatMessage {
        string id
        string userId
        string matchId
        string text
    }
```

### Important database constraints

- Ball sequence numbers are unique per match.
- Predictions are unique per user, match, cycle, innings and over.
- Foreign keys maintain relationships between records.
- Cycle numbers separate repeated demo matches.
- Previous ball records are retained.

## 6. Always-Live Match Simulator

The simulator runs on the backend and generates a delivery approximately every 2.5 seconds.

### Workflow

```mermaid
flowchart TD
    A[Simulator Timer] --> B[Acquire Match Lock]
    B --> C[Read Current Match State]
    C --> D[Generate Next Delivery]
    D --> E[Save Ball in PostgreSQL]
    E --> F[Update Scoreboard]
    F --> G[Broadcast Ball Event]
    G --> H{Match Completed?}
    H -->|No| I[Wait for Next Tick]
    I --> A
    H -->|Yes| J[Mark Match Completed]
    J --> K[Start New Cycle]
    K --> A
```

### Important implementation details

- The simulator is server-side.
- Browser refreshes do not reset match state.
- A database advisory lock protects concurrent match updates.
- Ball sequence numbers continue increasing globally.
- Each ball is persisted before broadcasting.
- Completed match cycles remain available in database history.
- A new cycle starts automatically after completion.

## 7. Real-Time Communication

Socket.IO provides live updates through the `/ws` endpoint.

Connection example:

```text
/ws?matchId=demo&since=0
```

### Ball delivery flow

1. Simulator generates a delivery.
2. Backend stores the delivery in PostgreSQL.
3. Backend broadcasts the ball event.
4. Connected clients receive the event.
5. Frontend updates the scoreboard and ball history.

### Reconnection and replay

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Socket.IO Server
    participant D as PostgreSQL

    C->>S: Connect with matchId and since
    S->>S: Enable buffering
    S->>D: Query balls after sequence
    D-->>S: Ordered persisted balls
    S-->>C: Replay missed deliveries
    S->>S: Flush buffered live events
    S-->>C: Continue live delivery
```

This mechanism helps clients recover missed deliveries after temporary disconnection.

## 8. Prediction System

Fans predict the total runs for the next over.

### Prediction buckets

| Bucket | Runs |
|---|---|
| 0–5 | Zero to five |
| 6–10 | Six to ten |
| 11+ | Eleven or more |

### Rules

- One prediction per fan per match cycle, innings and over.
- Predictions lock when the selected over starts.
- The backend calculates the actual over total.
- Points are awarded after the over or innings finishes.

### Scoring

| Result | Points |
|---|---:|
| Exact bucket | 10 |
| Adjacent bucket | 3 |
| Incorrect bucket | 0 |

The leaderboard displays earned prediction points.

## 9. Chat System

The chat system supports real-time communication between authenticated users.

Features:

- Authenticated message submission.
- Message history.
- Socket.IO-based updates.
- Content moderation.
- Maximum five messages per ten seconds per account.

Blocked content receives an HTTP 422 response.

## 10. AI Match Assistant

The application provides AI-powered commentary and match questions.

### AI commentary

- Generated asynchronously from delivery facts.
- Does not block scoreboard updates.
- Sent as a later commentary event.

### Ask-the-match

- Uses stored match information and database aggregates for numeric match facts.
- Supports predefined match-related questions.
- Refuses unsupported questions.
- Does not invent scores or match statistics.

The database remains the source of truth for numerical match information.

## 11. Security Architecture

| Security measure | Implementation |
|---|---|
| Authentication | JWT |
| Password protection | bcrypt |
| Authorization | Server-side role checks |
| Input validation | Zod |
| HTTP security headers | Helmet |
| Cross-origin requests | CORS |
| API rate limiting | Express Rate Limit |
| Chat rate limiting | Five messages per ten seconds |
| Database access | Prisma |

Sensitive information is stored in environment variables rather than source code.

## 12. Deployment Architecture

### Frontend

- Hosted on Vercel.
- Built using Vite.
- Uses production API and Socket.IO URLs.

### Backend

- Hosted on Render.
- Runs the Express API and Socket.IO server.
- Runs the automatic demo simulator.
- Connects to PostgreSQL.

### Database

- Render-managed PostgreSQL.
- Stores users, matches, deliveries, predictions and chat messages.

### Production URLs

Frontend:

https://krikbuzz-live-quii.vercel.app

Backend:

https://krikbuzz-api-nmgp.onrender.com

Health endpoint:

https://krikbuzz-api-nmgp.onrender.com/api/health

## 13. Scalability and Future Improvements

The current simulator is intended for a single backend instance.

For horizontal scaling:

- Redis Pub/Sub and a Socket.IO Redis adapter can distribute events.
- A dedicated simulator worker should ensure only one active simulator generates deliveries.
- Database connection pooling can improve database efficiency.
- Caching can reduce repeated database reads.
- Load testing should measure concurrent client performance.
- Monitoring should track latency, errors and connection health.

The application should be load-tested before making claims about high concurrent-user capacity.

## 14. Conclusion

Krikbuzz Live combines a continuous cricket simulator, real-time communication, prediction scoring, secure authentication and grounded AI match assistance.

Its architecture separates the frontend, backend and database while keeping the backend responsible for match state and data consistency.
