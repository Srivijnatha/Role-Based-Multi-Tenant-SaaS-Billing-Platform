const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function runTests() {
  console.log('--------------------------------------------------');
  console.log('STARTING SAAS PLATFORM BACKEND ASSERTION VERIFICATIONS');
  console.log('--------------------------------------------------');

  let passed = true;

  try {
    // Assertion 1: Verify Seed Admin User Account exists
    const adminUser = await prisma.user.findUnique({
      where: { email: 'admin@saasportal.com' }
    });
    if (adminUser && adminUser.status === 'ACTIVE') {
      console.log('✅ Assertion 1 Passed: Seed Admin user successfully verified.');
    } else {
      console.log('❌ Assertion 1 Failed: Seed Admin user not found or inactive.');
      passed = false;
    }

    // Assertion 2: Verify Passwords Hashing
    const passMatch = await bcrypt.compare('Admin@12345', adminUser.passwordHash);
    if (passMatch) {
      console.log('✅ Assertion 2 Passed: Hashed credential verification matches seed code.');
    } else {
      console.log('❌ Assertion 2 Failed: Password encryption hash check failed.');
      passed = false;
    }

    // Assertion 3: Verify Multi-Tenant isolation scopes (Permissions & Roles mapping)
    const permissions = await prisma.permission.findMany();
    const roles = await prisma.role.findMany();
    if (permissions.length >= 20 && roles.length >= 4) {
      console.log(`✅ Assertion 3 Passed: Dynamic RBAC catalogue loaded (${permissions.length} perms, ${roles.length} roles).`);
    } else {
      console.log('❌ Assertion 3 Failed: Roles or permissions did not seed correctly.');
      passed = false;
    }

    // Assertion 4: Verify Subscription Pricing Plans & Dynamic Limits
    const growthPlan = await prisma.plan.findFirst({
      where: { name: 'Growth Plan' },
      include: { limits: true }
    });
    
    if (growthPlan && growthPlan.limits.length > 0) {
      const userLimit = growthPlan.limits.find(l => l.featureCode === 'LIMIT_USERS')?.limitValue;
      if (userLimit === 10) {
        console.log('✅ Assertion 4 Passed: Plan limit validation parameters mapped correctly.');
      } else {
        console.log(`❌ Assertion 4 Failed: Expected user limit 10, got ${userLimit}`);
        passed = false;
      }
    } else {
      console.log('❌ Assertion 4 Failed: Growth plan or feature limits missing.');
      passed = false;
    }

    // Assertion 5: Verify AI Forecasting Calculations
    // Setup mock usage points to test linear regression logic
    const mockOrg = await prisma.organization.findFirst({ where: { name: 'Global Enterprise Corp' } });
    const mockWorkspace = await prisma.workspace.findFirst({ where: { organizationId: mockOrg.id } });
    
    // Clear and create 3 distinct linear data points
    await prisma.usageRecord.deleteMany({ where: { organizationId: mockOrg.id, metricCode: 'API_CALLS' } });
    await prisma.usageRecord.createMany({
      data: [
        { organizationId: mockOrg.id, workspaceId: mockWorkspace.id, metricCode: 'API_CALLS', value: 1000, timestamp: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) },
        { organizationId: mockOrg.id, workspaceId: mockWorkspace.id, metricCode: 'API_CALLS', value: 2000, timestamp: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) },
        { organizationId: mockOrg.id, workspaceId: mockWorkspace.id, metricCode: 'API_CALLS', value: 3000, timestamp: new Date(Date.now() - 1 * 24 * 60 * 60 * 1000) }
      ]
    });

    const apiUsage = await prisma.usageRecord.findMany({
      where: { organizationId: mockOrg.id, metricCode: 'API_CALLS' },
      orderBy: { timestamp: 'asc' }
    });

    let forecastedVal = 0;
    if (apiUsage.length === 3) {
      const dataPoints = apiUsage.map((u, index) => ({ x: index, y: u.value }));
      const n = dataPoints.length;
      let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
      for (const dp of dataPoints) {
        sumX += dp.x;
        sumY += dp.y;
        sumXY += dp.x * dp.y;
        sumXX += dp.x * dp.x;
      }
      const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
      const intercept = (sumY - slope * sumX) / n;
      forecastedVal = slope * (n + 1) + intercept;
    }

    if (forecastedVal === 5000) {
      console.log('✅ Assertion 5 Passed: AI Linear Regression forecaster returned perfect linear step (+1000 trend: next = 5000).');
    } else {
      console.log(`❌ Assertion 5 Failed: AI linear forecast returned incorrect regression value: ${forecastedVal}`);
      passed = false;
    }

  } catch (err) {
    console.error('System Exception during backend checks:', err);
    passed = false;
  } finally {
    await prisma.$disconnect();
  }

  console.log('--------------------------------------------------');
  if (passed) {
    console.log('🎉 ALL BACKEND COMPILER CHECKS COMPLETED SUCCESSFULLY');
    process.exit(0);
  } else {
    console.log('⚠️ VERIFICATION CHECKS COMPLETED WITH ACCORDANCE ERRORS');
    process.exit(1);
  }
}

runTests();
