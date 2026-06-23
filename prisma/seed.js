const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding SaaS database...');

  // 1. Clean existing records (Optional, in order of dependency)
  await prisma.rolePermission.deleteMany({});
  await prisma.userRole.deleteMany({});
  await prisma.apiKey.deleteMany({});
  await prisma.auditLog.deleteMany({});
  await prisma.notification.deleteMany({});
  await prisma.notificationTemplate.deleteMany({});
  await prisma.referral.deleteMany({});
  await prisma.coupon.deleteMany({});
  await prisma.invoice.deleteMany({});
  await prisma.payment.deleteMany({});
  await prisma.usageRecord.deleteMany({});
  await prisma.subscriptionAddon.deleteMany({});
  await prisma.subscription.deleteMany({});
  await prisma.planFeatureLimit.deleteMany({});
  await prisma.plan.deleteMany({});
  await prisma.team.deleteMany({});
  await prisma.department.deleteMany({});
  await prisma.workspace.deleteMany({});
  await prisma.userSession.deleteMany({});
  await prisma.role.deleteMany({});
  await prisma.permission.deleteMany({});
  await prisma.user.deleteMany({});
  await prisma.organization.deleteMany({});

  console.log('Cleaned database tables.');

  // 2. Create System Permissions
  const permissionsData = [
    // Billing Module
    { name: 'View Billing Details', code: 'billing:view', moduleCategory: 'BILLING', description: 'Can view billing dashboards and history' },
    { name: 'Manage Billing Methods', code: 'billing:edit', moduleCategory: 'BILLING', description: 'Can update payment methods and pay invoices' },
    { name: 'Manage Pricing Settings', code: 'billing:manage', moduleCategory: 'BILLING', description: 'Can change billing configurations (Admin only)' },
    // Subscription Module
    { name: 'View Subscription', code: 'subscription:view', moduleCategory: 'SUBSCRIPTION', description: 'Can view subscription status' },
    { name: 'Change Subscription', code: 'subscription:edit', moduleCategory: 'SUBSCRIPTION', description: 'Can upgrade, downgrade, or cancel subscription' },
    // Users Module
    { name: 'View Users List', code: 'users:view', moduleCategory: 'USERS', description: 'Can view members of the organization' },
    { name: 'Invite Users', code: 'users:create', moduleCategory: 'USERS', description: 'Can invite new members' },
    { name: 'Edit Users', code: 'users:edit', moduleCategory: 'USERS', description: 'Can change user roles and profiles' },
    { name: 'Delete/Remove Users', code: 'users:delete', moduleCategory: 'USERS', description: 'Can kick members from the organization' },
    // Teams Module
    { name: 'View Teams', code: 'teams:view', moduleCategory: 'TEAMS', description: 'Can view teams and workspace layouts' },
    { name: 'Manage Teams', code: 'teams:manage', moduleCategory: 'TEAMS', description: 'Can create, edit, or delete teams and departments' },
    // Organizations & Workspaces
    { name: 'View Organization', code: 'org:view', moduleCategory: 'ORGANIZATIONS', description: 'Can view organization and workspaces' },
    { name: 'Manage Organization', code: 'org:edit', moduleCategory: 'ORGANIZATIONS', description: 'Can edit workspaces and organization settings' },
    // Reports & Analytics
    { name: 'View Reports', code: 'reports:view', moduleCategory: 'REPORTS', description: 'Can view user lists and audit summaries' },
    { name: 'View BI Analytics', code: 'analytics:view', moduleCategory: 'ANALYTICS', description: 'Can view revenue charts and usage predictions' },
    // Audit Logs
    { name: 'View Audit Logs', code: 'audit:view', moduleCategory: 'AUDITLOGS', description: 'Can inspect user activities and system actions' },
    // Notifications Module
    { name: 'View Notifications', code: 'notification:view', moduleCategory: 'NOTIFICATIONS', description: 'Can view notifications' },
    { name: 'Manage Notification Settings', code: 'notification:edit', moduleCategory: 'NOTIFICATIONS', description: 'Can edit alert preferences and templates' },
    // System Settings
    { name: 'View System Settings', code: 'settings:view', moduleCategory: 'SETTINGS', description: 'Can view account/organization settings' },
    { name: 'Manage Settings', code: 'settings:edit', moduleCategory: 'SETTINGS', description: 'Can edit webhooks, API keys, and configurations' }
  ];

  const permissions = {};
  for (const perm of permissionsData) {
    const created = await prisma.permission.create({ data: perm });
    permissions[perm.code] = created;
  }
  console.log(`Created ${Object.keys(permissions).length} system permissions.`);

  // 3. Create Default Global Roles
  const superAdminRole = await prisma.role.create({
    data: { name: 'Super Admin', description: 'Full access to all modules and configurations', isSystem: true }
  });

  const adminRole = await prisma.role.create({
    data: { name: 'Administrator', description: 'Full access to organization controls and settings', isSystem: true }
  });

  const billingRole = await prisma.role.create({
    data: { name: 'Billing Manager', description: 'Can edit subscriptions, invoices, and billing rules', isSystem: true }
  });

  const memberRole = await prisma.role.create({
    data: { name: 'Standard Member', description: 'Default workspace user permissions', isSystem: true }
  });

  console.log('Created default system roles.');

  // 4. Map Permissions to Roles
  // Super Admin gets all permissions
  for (const perm of Object.values(permissions)) {
    await prisma.rolePermission.create({
      data: { roleId: superAdminRole.id, permissionId: perm.id }
    });
  }

  // Admin gets everything except maybe reporting/analytics deletion details
  const adminPermissions = Object.values(permissions).filter(p => !p.code.includes('billing:manage'));
  for (const perm of adminPermissions) {
    await prisma.rolePermission.create({
      data: { roleId: adminRole.id, permissionId: perm.id }
    });
  }

  // Billing Manager gets Billing, Subscription, and view-level permissions
  const billingPermissions = Object.values(permissions).filter(p => 
    p.code.startsWith('billing:') || 
    p.code.startsWith('subscription:') || 
    p.code === 'org:view' || 
    p.code === 'users:view'
  );
  for (const perm of billingPermissions) {
    await prisma.rolePermission.create({
      data: { roleId: billingRole.id, permissionId: perm.id }
    });
  }

  // Member gets read-only/workspace permissions
  const memberPermissions = Object.values(permissions).filter(p => 
    p.code === 'org:view' || 
    p.code === 'users:view' || 
    p.code === 'teams:view' || 
    p.code === 'notification:view' || 
    p.code === 'settings:view'
  );
  for (const perm of memberPermissions) {
    await prisma.rolePermission.create({
      data: { roleId: memberRole.id, permissionId: perm.id }
    });
  }

  console.log('Associated permissions to roles.');

  // 5. Create Default Subscription Plans & Limit Configs
  const plansData = [
    {
      name: 'Free Trial',
      description: 'Start exploring the platform with essential access.',
      basePrice: 0.0,
      billingCycle: 'MONTHLY',
      trialDays: 14,
      currency: 'USD',
      limits: [
        { code: 'LIMIT_USERS', val: 3 },
        { code: 'LIMIT_STORAGE_GB', val: 2 },
        { code: 'LIMIT_API_CALLS', val: 1000 },
        { code: 'LIMIT_WORKSPACES', val: 1 },
        { code: 'ALLOW_WHITE_LABEL', val: 0 }
      ]
    },
    {
      name: 'Growth Plan',
      description: 'Perfect for growing teams that need reliable scales.',
      basePrice: 49.00,
      billingCycle: 'MONTHLY',
      trialDays: 0,
      currency: 'USD',
      limits: [
        { code: 'LIMIT_USERS', val: 10 },
        { code: 'LIMIT_STORAGE_GB', val: 20 },
        { code: 'LIMIT_API_CALLS', val: 50000 },
        { code: 'LIMIT_WORKSPACES', val: 3 },
        { code: 'ALLOW_WHITE_LABEL', val: 0 }
      ]
    },
    {
      name: 'Enterprise Suite',
      description: 'Unlimited capability, custom settings, and priority support.',
      basePrice: 299.00,
      billingCycle: 'ANNUAL', // Base annual price, we can bill $299*12 or directly. Let's make basePrice 299 per month billed annually ($3588/yr) or basePrice $299/year. Let's say $299 per month (represented as 299.00 basePrice, or basePrice 3588.00). Let's keep it $299.00 basePrice.
      trialDays: 0,
      currency: 'USD',
      limits: [
        { code: 'LIMIT_USERS', val: 100 },
        { code: 'LIMIT_STORAGE_GB', val: 500 },
        { code: 'LIMIT_API_CALLS', val: 1000000 },
        { code: 'LIMIT_WORKSPACES', val: 20 },
        { code: 'ALLOW_WHITE_LABEL', val: 1 }
      ]
    }
  ];

  for (const planData of plansData) {
    const plan = await prisma.plan.create({
      data: {
        name: planData.name,
        description: planData.description,
        basePrice: planData.basePrice,
        billingCycle: planData.billingCycle,
        trialDays: planData.trialDays,
        currency: planData.currency
      }
    });

    for (const limit of planData.limits) {
      await prisma.planFeatureLimit.create({
        data: {
          planId: plan.id,
          featureCode: limit.code,
          limitValue: limit.val,
          isEnabled: true
        }
      });
    }
  }
  console.log('Created dynamic plans and plan limits.');

  // 6. Create Default Coupons
  await prisma.coupon.createMany({
    data: [
      { code: 'WELCOME10', description: '10% Off your first subscription cycle', discountType: 'PERCENT', discountValue: 10, timesUsed: 0 },
      { code: 'SUMMER50', description: 'Special Summer Discount 50%', discountType: 'PERCENT', discountValue: 50, timesUsed: 0 },
      { code: 'FLAT20', description: '$20 off on upgrade packs', discountType: 'FIXED', discountValue: 20, timesUsed: 0 }
    ]
  });
  console.log('Created default promotional coupons.');

  // 7. Create Default Notification Templates
  await prisma.notificationTemplate.createMany({
    data: [
      { code: 'BILLING_SUCCESS', subject: 'Payment Successful', bodyTemplate: 'Dear {{name}}, we have successfully processed your payment of {{amount}} for {{planName}}.', channel: 'EMAIL' },
      { code: 'BILLING_FAILED', subject: 'Action Required: Payment Failed', bodyTemplate: 'Dear {{name}}, your payment of {{amount}} for subscription renewal failed. We will retry in 2 days.', channel: 'EMAIL' },
      { code: 'RENEWAL_REMINDER', subject: 'Your subscription is renewing soon', bodyTemplate: 'Hi {{name}}, your subscription to {{planName}} is scheduled for auto-renewal on {{date}}.', channel: 'EMAIL' },
      { code: 'TEAM_INVITATION', subject: 'You have been invited to join {{orgName}}', bodyTemplate: 'Hi, {{senderName}} has invited you to join the department {{deptName}} in {{orgName}}.', channel: 'EMAIL' },
      { code: 'SECURITY_ALERT', subject: 'Security Notice: New Login Detected', bodyTemplate: 'A new login was recorded for your account from device {{device}} on IP {{ip}}.', channel: 'IN_APP' }
    ]
  });
  console.log('Created default notification templates.');

  // 8. Create Default User (Super Admin account)
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash('Admin@12345', salt);

  const defaultUser = await prisma.user.create({
    data: {
      email: 'admin@saasportal.com',
      passwordHash: passwordHash,
      status: 'ACTIVE',
      mfaEnabled: false
    }
  });

  // 9. Create Default Organization & Workspace
  const defaultOrg = await prisma.organization.create({
    data: {
      name: 'Global Enterprise Corp',
      customDomain: 'global.saasportal.com',
      primaryColor: '#D4AF37', // Gold
      secondaryColor: '#0F1115' // Slate
    }
  });

  const defaultWorkspace = await prisma.workspace.create({
    data: {
      organizationId: defaultOrg.id,
      name: 'HQ Operations Workspace',
      description: 'Default operations workspace for Global Enterprise Corp'
    }
  });

  const billingDept = await prisma.department.create({
    data: {
      organizationId: defaultOrg.id,
      name: 'Finance & Accounts'
    }
  });

  await prisma.team.create({
    data: {
      departmentId: billingDept.id,
      workspaceId: defaultWorkspace.id,
      name: 'Billing & Subscriptions Team'
    }
  });

  // 10. Map Default User as Super Admin of Default Org
  await prisma.userRole.create({
    data: {
      userId: defaultUser.id,
      roleId: superAdminRole.id,
      organizationId: defaultOrg.id
    }
  });

  // 11. Create a Default Subscription to the Growth Plan for Acme Corp
  const growthPlan = await prisma.plan.findFirst({ where: { name: 'Growth Plan' } });
  const start = new Date();
  const end = new Date();
  end.setDate(start.getDate() + 30); // 30 days period

  const sub = await prisma.subscription.create({
    data: {
      organizationId: defaultOrg.id,
      planId: growthPlan.id,
      status: 'ACTIVE',
      startDate: start,
      currentPeriodEnd: end,
      autoRenew: true
    }
  });

  // Create default Payment History & Invoice
  const payment = await prisma.payment.create({
    data: {
      subscriptionId: sub.id,
      amount: 49.00,
      status: 'SUCCESS',
      paymentMethod: 'CARD',
      transactionId: 'txn_' + Math.random().toString(36).substr(2, 9)
    }
  });

  await prisma.invoice.create({
    data: {
      organizationId: defaultOrg.id,
      subscriptionId: sub.id,
      paymentId: payment.id,
      invoiceNumber: 'INV-2026-' + Math.floor(1000 + Math.random() * 9000),
      currency: 'USD',
      subtotal: 49.00,
      taxRate: 0.0,
      taxAmount: 0.0,
      discountAmount: 0.0,
      total: 49.00,
      status: 'PAID'
    }
  });

  // Create default usage statistics for Acme
  await prisma.usageRecord.createMany({
    data: [
      { organizationId: defaultOrg.id, workspaceId: defaultWorkspace.id, metricCode: 'API_CALLS', value: 12450 },
      { organizationId: defaultOrg.id, workspaceId: defaultWorkspace.id, metricCode: 'STORAGE_BYTES', value: 12 * 1024 * 1024 * 1024 }, // 12 GB
      { organizationId: defaultOrg.id, workspaceId: defaultWorkspace.id, metricCode: 'ACTIVE_USERS', value: 4 }
    ]
  });

  console.log('Seeded initial billing logs and usage stats.');
  console.log('SaaS Portal Database seeding complete!');
  console.log('Admin Login: admin@saasportal.com / Admin@12345');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
