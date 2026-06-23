# Role-Based Multi-Tenant SaaS Billing Platform

A customizable multi-tenant SaaS billing and subscription portal with role-based access controls (RBAC) and AI companion integration.

## Installation & Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Run database migrations**:
   ```bash
   npx prisma migrate dev --name init
   ```

3. **Seed initial data**:
   ```bash
   npm run db:seed
   ```

4. **Start the application**:
   ```bash
   npm start
   ```

The portal will be running at [http://localhost:3000](http://localhost:3000).

---

## Default Login Credentials

* **Email**: `admin@saasportal.com`
* **Password**: `Admin@12345`
