# Guardião

### Legal Fee & Contract Management Platform

Guardião is a financial management platform designed for legal professionals to manage client contracts, legal fees, instalment schedules and payment tracking.

The platform helps professionals organise their financial operations, monitor outstanding payments and maintain better visibility over their expected revenue.

## Application Preview

<!-- Add your actual application screenshots to docs/images/ -->

![Guardião Dashboard](./assets/images/Screenshot_20261212_170148_Chrome.jpg)

*Financial dashboard displaying expected revenue, received payments, overdue instalments and upcoming payments.*

## Key Features

### Financial Dashboard

- Overview of expected monthly revenue.
- Tracking of received payments.
- Monitoring of overdue and upcoming instalments.
- Financial summaries and payment notifications.

### Contract Management

- Create and manage client contracts.
- Define contract values and payment conditions.
- Configure instalment schedules.
- Track contract payment status.

### Payment Management

- Generate instalments based on contract configuration.
- Track payment statuses.
- Monitor overdue payments.
- Maintain financial and payment records.

### Authentication and Security

- Email and password authentication.
- Google authentication.
- JWT-based authentication.
- Protected API routes.
- Token management and validation.

## Tech Stack

The project uses a client-server architecture.

| Layer | Technology |
|---|---|
| Backend | Node.js |
| Database | PostgreSQL |
| API | REST |
| Containerisation | Docker |
| Mobile application | Android / iOS |

> Update this table with the exact frontend framework, authentication libraries and other dependencies used in the project.

## Architecture

The application follows a client-server architecture.

- **Mobile Application:** Provides the user interface for managing contracts and payments.
- **Backend API:** Handles business logic, authentication, validation and financial operations.
- **Database:** PostgreSQL stores users, contracts, instalments and payment records.
- **Infrastructure:** Docker Compose simplifies local database setup.

### Main Data Flow

```text
Mobile Application
       |
       | HTTP Requests
       v
   Node.js API
       |
       | Business Logic
       v
   PostgreSQL
       |
       v
  Financial Records
```

## Getting Started

### Prerequisites

Make sure you have the following installed:

- Node.js
- npm
- Docker
- Docker Compose
- PostgreSQL (if running the database outside Docker)

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR_USERNAME/guardiao-api.git
cd guardiao-api
```

### 2. Start PostgreSQL

Start the database using Docker Compose:

```bash
docker compose up -d
```

### 3. Configure Environment Variables

Create your environment configuration file:

```bash
cp .env.example .env
```

Update the variables according to your local environment.

### 4. Install Dependencies

```bash
npm install
```

### 5. Start the API

```bash
npm run dev
```

The API should now be available at the port configured in your environment.

## API Overview

The REST API provides endpoints for authentication, contract management and payment operations.

### Authentication

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/auth/register` | Register a user |
| POST | `/api/auth/login` | Authenticate a user |
| POST | `/api/auth/refresh` | Refresh authentication |
| POST | `/api/auth/forgot-password` | Request password recovery |
| POST | `/api/auth/reset-password` | Reset password |
| POST | `/api/auth/google` | Google authentication |

### Contracts

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/contracts` | Retrieve contracts |
| POST | `/api/contracts` | Create a contract |
| GET | `/api/contracts/:id` | Retrieve contract details |
| PUT | `/api/contracts/:id` | Update a contract |
| DELETE | `/api/contracts/:id` | Delete a contract |

### Payments

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/payments` | Retrieve payments |
| POST | `/api/payments` | Register a payment |

> Verify every route against the actual source code before publishing this endpoint reference. Add any implemented endpoints that are missing.

## Database

PostgreSQL is used to manage the application's persistent data.

The database handles the main entities:

- Users
- Clients
- Contracts
- Instalments
- Payments

The relational structure supports the association between contracts, their instalments and corresponding payment records.

## Security

Security considerations documented for the project include:

- Token-based authentication.
- Protected API endpoints.
- Password handling and authentication validation.
- Environment-based configuration.
- HTTPS for production deployments.

> Keep this section aligned with the actual implementation. Do not claim a security measure is implemented unless it is present and configured in the code.

## Current Implementation

The following features are identified in the project documentation:

- [x] Financial dashboard.
- [x] Contract creation and management.
- [x] Instalment generation.
- [x] Payment tracking.
- [x] Overdue payment monitoring.
- [x] PostgreSQL integration.
- [x] Node.js REST API.
- [x] Email authentication.
- [x] Google authentication.

Update this checklist as the implementation changes.

## Future Improvements

Potential improvements for future releases:

- Advanced financial reporting.
- Automated payment reminders.
- Real-time notifications.
- Expanded analytics and reporting.
- Automated backend and mobile application testing.
- Cloud infrastructure and deployment automation.

## Project Structure

```text
guardiao/
├── backend/
│   ├── src/
│   ├── package.json
│   ├── .env.example
│   └── Dockerfile
├── mobile/
│   ├── src/
│   ├── assets/
│   └── package.json
├── docs/
│   └── images/
├── docker-compose.yml
└── README.md
```

> Adjust this example to match the actual repository structure.

## About the Project

Guardião was developed to address a practical challenge in legal financial management: keeping contracts, instalments and incoming payments organised in a single platform.

The project demonstrates full-stack development concepts, REST API design, relational database management, authentication and mobile application development.

## Related Repositories

- **Backend API:** [Guardião API](https://github.com/heullersuarez/guardiao-api) — REST API responsible for authentication, contract management, instalments and financial operations.

## Author

**Héuller**

Software Developer

- GitHub: https://github.com/heullersuarez
- LinkedIn: https://linkedin.com/in/heuller-soares
