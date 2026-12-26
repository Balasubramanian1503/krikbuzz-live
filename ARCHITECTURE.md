
# Krikbuzz Live — System Architecture

## 1. Overview

Krikbuzz Live is an always-live cricket application built using React, TypeScript, Node.js, Express, PostgreSQL, Prisma and Socket.IO.

The application provides:

- Continuous demo cricket match simulation.
- Live scoreboard and ball-by-ball updates.
- Fan predictions and leaderboard.
- Moderated real-time chat.
- AI-powered match commentary and match assistance.
- Secure authentication and role-based authorization.

The backend simulator continuously generates deliveries for the demo match. When a match completes, a new match cycle starts automatically while previous delivery records remain stored.

The backend acts as the source of truth for match state and application data.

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

### Responsibilities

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

### Responsibilities

- User authentication and authorization.
- Match and scoreboard operations.
- Ball simulation.
- Prediction processing and scoring.
- Chat validation and moderation.
- AI commentary and match questions.
- Socket.IO event broadcasting.

The backend controls match state and validates operations before storing data in PostgreSQL.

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
- Cycle numbers distinguish repeated demo match sessions.
- Previous ball records are retained.
- Sequence numbers continue increasing across match cycles.

### Why cycles are used

The simulator continuously restarts the demo match after completion.

The `cycle` field identifies which session a ball belongs to. This allows the application to display the active match independently while preserving historical deliveries.

The global sequence number helps clients identify the latest delivery and recover missed events after reconnection.

## 6. Always-Live Match Simulator

The simulator runs on the backend and generates a delivery approximately every 2.5 seconds.

### Workflow

```mermaid
flowchart TD
    A[Simulator Timer] --> B[Acquire Match Lock]
    B --> C[Read Current Match State]
    C --> D[Generate Next Delivery]
    D --> E[Save Ball in PostgreSQL]
    E --> F[Update Match State]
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
- A PostgreSQL advisory transaction lock protects concurrent match updates.
- Ball sequence numbers continue increasing globally.
- Each ball is persisted before broadcasting.
- Completed match cycles remain available in database history.
- A new cycle starts automatically after completion.
- The simulator interval is approximately 2.5 seconds.

### Concurrency consideration

The current simulator is designed for a single backend instance.

Running multiple backend instances without coordinating simulator ownership could result in duplicate simulator workers. A dedicated worker or distributed lease mechanism is required before horizontal scaling.

## 7. Real-Time Communication

Socket.IO provides live updates through the `/ws` endpoint.

Connection example:

```text
/ws?matchId=demo&since=0
```

### Ball delivery flow

1. Simulator generates a delivery.
2. Backend stores the delivery in PostgreSQL.
3. Backend creates the ball event payload.
4. Connected clients receive the event through Socket.IO.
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

### Replay mechanism

- Client sends its last received sequence number.
- Server temporarily buffers new live events.
- Server queries persisted balls after the supplied sequence.
- Historical deliveries are emitted in sequence order.
- Buffered live events are delivered after replay.
- Client continues receiving new live events.

This mechanism helps clients recover missed deliveries after temporary disconnection without requiring a full page refresh.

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

### Features

- Authenticated message submission.
- Message history.
- Socket.IO-based updates.
- Content moderation.
- Maximum five messages per ten seconds per account.

Blocked content receives an HTTP 422 response.

Excessive chat requests receive an HTTP 429 response.

## 10. AI Match Assistant

The application provides AI-powered commentary and match questions.

### AI commentary

- Generated asynchronously from delivery facts.
- Does not block scoreboard updates.
- Sent as a later commentary event.

### Ask-the-match

- Uses stored match information and database aggregates for numerical match facts.
- Supports predefined match-related questions.
- Refuses unsupported questions.
- Does not invent scores or match statistics.
- Refuses unsupported future match-result predictions.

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
| Chat moderation | Content validation and moderation logic |

### Authentication and authorization

- Passwords are stored as bcrypt hashes.
- JWT tokens are used to authenticate protected requests.
- User roles are checked on the backend.
- FAN users cannot access ADMIN-only endpoints.
- Sensitive environment variables are not stored in source code.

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

## 13. Testing and Verification

### Automated tests

Backend tests are executed using:

```bash
npm test -w api
```

Latest recorded result:

| Metric | Result |
|---|---:|
| Total tests | 17 |
| Passed | 17 |
| Failed | 0 |

### Build verification

| Component | Result |
|---|---|
| Backend TypeScript build | Passed |
| Frontend TypeScript and Vite build | Passed |

### Production verification

The following behaviors were manually verified against the deployed application:

- Fan login and Admin login.
- Signup and duplicate-email handling (HTTP 409).
- Fan prediction submission.
- Prediction scoring: exact (10), adjacent (3), incorrect (0).
- Admin-only endpoint protection (HTTP 403).
- Real-time chat between sessions.
- Chat moderation returning HTTP 422.
- Chat rate limiting returning HTTP 429.
- Automatic match cycle restart.
- WebSocket reconnection.
- Missed-ball replay after reconnection.
- Live scoreboard updates without refreshing.
- Mobile layout check.

### 50-client WebSocket load test

A 60-second test connected 50 WebSocket clients to the deployed demo match. The test measured the time spread between the first and last connected client receiving each new live ball event.

| Metric | Observed result |
|---|---:|
| Test duration | 60 seconds |
| Clients requested | 50 |
| Clients connected | 50 |
| Connection errors | 0 |
| Unique live ball sequences | 24 |
| Fully delivered sequences | 24 |
| Partially delivered sequences | 0 |
| Total client events received | 1,200 |
| Duplicate client events | 0 |
| P50 broadcast spread | 10.72 ms |
| P95 broadcast spread | 500.88 ms |
| Maximum broadcast spread | 598.73 ms |

**Result:** All 24 observed live sequences reached all 50 connected clients, with no partial deliveries or duplicate events. The measured P95 broadcast spread was below one second.

**Measurement limitation:** Broadcast spread measures the difference between the first and last client receiving the same event. It does not measure absolute server-to-client latency. The test covered 24 live sequences over 60 seconds and does not establish performance under larger workloads.

## 14. Scalability and Future Improvements

The current simulator is intended for a single backend instance.

For horizontal scaling:

- Redis Pub/Sub and a Socket.IO Redis adapter can distribute events across backend instances.
- A dedicated simulator worker should ensure only one active simulator generates deliveries.
- A distributed lease or leader-election mechanism can coordinate simulator ownership.
- Database connection pooling can improve database efficiency.
- Caching can reduce repeated database reads.
- Backpressure and connection limits can improve WebSocket reliability.
- Monitoring should track latency, errors and connection health.
- Load testing should measure concurrent client performance using reliable timestamps.

The application should undergo additional load testing before making claims about larger concurrent-user capacity.

## 15. Conclusion

Krikbuzz Live combines a continuous cricket simulator, real-time communication, prediction scoring, secure authentication and grounded AI match assistance.

Its architecture separates the frontend, backend and database while keeping the backend responsible for match state and data consistency.

The project demonstrates real-time application development, persistent event history, reconnect recovery, role-based security and AI integration in a deployed cricket application.
