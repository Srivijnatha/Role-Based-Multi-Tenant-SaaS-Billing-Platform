# Role-Based Multi-Tenant SaaS Billing Platform

A modern, secure, and customizable Enterprise Role-Based SaaS Billing & Subscription Management Portal. This application manages multi-tenancy, workspace isolation, subscription configurations, role-based access controls (RBAC), simulated metrics tracking, and white-label theme customization.

## Key Features

- **Multi-Tenancy & Workspace Isolation**: Clean division of organization accounts and workspaces with dynamic switcher selectors in the header.
- **Granular RBAC System**: Customize and test role-based access permissions dynamically via the RBAC designer panel.
- **Interactive BI Dashboard**: View analytics charts, check plan utilization metrics, simulate real-time API/storage usage events, and examine AI-driven churn predictions.
- **Custom Branding**: Fully white-label the portal per-tenant. Configure branding elements like custom names, custom domains, primary/secondary colors, and custom theme presets.
- **Smart AI Billing Companion**: Ask the built-in AI companion chatbot queries like *"predict my upcoming bill"* or *"how to optimize costs"* to get instant forecasting recommendations.
- **Promotional Coupons & MFA**: Secure sign-in system with Optional MFA verification screens and promotional code discount calculations.

## Tech Stack

- **Frontend**: Vanilla JavaScript (SPA architecture), CSS (Harmonious Dark Theme, custom properties variables), HTML5 (Semantic Structure)
- **Backend**: Node.js, Express.js (REST API layer)
- **Database**: SQLite (local storage support)
- **ORM**: Prisma client ORM

---

## Installation & Setup

Follow these steps to get the server up and running on your local machine:

### 1. Install Dependencies
Clone the repository, navigate to the folder, and run:
```bash
npm install
```

### 2. Configure Database & Migrations
Create your database and generate Prisma Client bindings:
```bash
npx prisma migrate dev --name init
```

### 3. Seed Mock Data
Pre-populate the database with permissions, subscription plans, default coupons, templates, and a default administrative user account:
```bash
npm run db:seed
```

### 4. Start the Application
Start the Node server:
```bash
npm start
```

The application will be running at [http://localhost:3000](http://localhost:3000).

---

## Getting Started / Login Credentials

After seeding the database, you can log in to the administrative portal using these default credentials:

* **Email Address**: `admin@saasportal.com`
* **Password**: `Admin@12345`

You can customize the white-label branding, simulate metric usages, switch organizations/workspaces, or invite additional team members from the dashboard context.
