const express = require('express');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
const dotenv = require('dotenv');

dotenv.config();

const app = express();
const prisma = new PrismaClient();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'enterprise_super_secret_key_1337_gold_standard';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ==========================================
// MIDDLEWARES
// ==========================================

// Authenticate user via JWT Header
async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ error: 'Authentication token missing' });

  jwt.verify(token, JWT_SECRET, async (err, payload) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });

    try {
      const user = await prisma.user.findUnique({
        where: { id: payload.userId },
        select: { id: true, email: true, status: true }
      });

      if (!user) return res.status(404).json({ error: 'User not found' });
      if (user.status !== 'ACTIVE') return res.status(403).json({ error: 'User account is locked or suspended' });

      req.user = user;
      next();
    } catch (dbErr) {
      return res.status(500).json({ error: 'Database authentication error' });
    }
  });
}

// Check if user has specific permission inside the current active organization context
function requirePermission(permissionCode) {
  return async (req, res, next) => {
    const orgId = req.headers['x-organization-id'] || req.query.organizationId || req.body.organizationId;
    if (!orgId) {
      return res.status(400).json({ error: 'Organization ID context is missing in request headers (x-organization-id)' });
    }

    try {
      // Find user roles for this organization
      const userRoles = await prisma.userRole.findMany({
        where: {
          userId: req.user.id,
          organizationId: orgId,
          OR: [
            { expiresAt: null },
            { expiresAt: { gt: new Date() } }
          ]
        },
        include: {
          role: {
            include: {
              permissions: {
                include: {
                  permission: true
                }
              }
            }
          }
        }
      });

      // Gather all permission codes (including inherited roles)
      const allowedCodes = new Set();
      for (const ur of userRoles) {
        // Collect direct permissions
        ur.role.permissions.forEach(rp => allowedCodes.add(rp.permission.code));

        // Walk role inheritance chain if it exists
        let currentRole = ur.role;
        while (currentRole.inheritedRoleId) {
          const parentRole = await prisma.role.findUnique({
            where: { id: currentRole.inheritedRoleId },
            include: { permissions: { include: { permission: true } } }
          });
          if (!parentRole) break;
          parentRole.permissions.forEach(rp => allowedCodes.add(rp.permission.code));
          currentRole = parentRole;
        }
      }

      // Check if permission code matches
      if (allowedCodes.has(permissionCode) || allowedCodes.has('super-admin') || allowedCodes.has('*')) {
        req.userOrganizationRole = userRoles[0]?.role.name;
        next();
      } else {
        return res.status(403).json({ error: `Permission denied: ${permissionCode} is required.` });
      }
    } catch (err) {
      console.error('RBAC Middleware Error:', err);
      return res.status(500).json({ error: 'Authorization processing error' });
    }
  };
}

// Log actions dynamically in audit table
async function logAuditEvent(userId, orgId, eventType, req, details) {
  try {
    const ipAddress = req.ip || req.connection.remoteAddress;
    const device = req.headers['user-agent'] || 'Unknown Device';
    await prisma.auditLog.create({
      data: {
        userId,
        organizationId: orgId,
        eventType,
        ipAddress,
        device,
        details: JSON.stringify(details)
      }
    });
  } catch (err) {
    console.error('Failed to write audit log:', err);
  }
}

// ==========================================
// 1. AUTHENTICATION & SECURITY ENDPOINTS
// ==========================================

// Register User
app.post('/api/auth/register', async (req, res) => {
  const { email, password, orgName } = req.body;
  if (!email || !password || !orgName) {
    return res.status(400).json({ error: 'Email, password, and organization name are required.' });
  }

  // Password Strength Validation
  const pwdRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
  if (!pwdRegex.test(password)) {
    return res.status(400).json({
      error: 'Password must be at least 8 characters long and contain at least one uppercase letter, one lowercase letter, one number, and one special character.'
    });
  }

  try {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return res.status(400).json({ error: 'User email already exists.' });

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // Create User, Org, Workspace, default Member role mapping in one transaction
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email, passwordHash, status: 'ACTIVE' }
      });

      const org = await tx.organization.create({
        data: {
          name: orgName,
          primaryColor: '#D4AF37',
          secondaryColor: '#0F1115'
        }
      });

      const workspace = await tx.workspace.create({
        data: {
          organizationId: org.id,
          name: 'General Workspace',
          description: 'Default project workspace for ' + orgName
        }
      });

      // Find standard Admin role
      const adminRole = await tx.role.findFirst({
        where: { name: 'Administrator', isSystem: true }
      });

      await tx.userRole.create({
        data: {
          userId: user.id,
          roleId: adminRole.id,
          organizationId: org.id
        }
      });

      // Initialize Subscription with Free Trial plan
      const trialPlan = await tx.plan.findFirst({ where: { name: 'Free Trial' } });
      const trialEnd = new Date();
      trialEnd.setDate(trialEnd.getDate() + 14);

      await tx.subscription.create({
        data: {
          organizationId: org.id,
          planId: trialPlan.id,
          status: 'TRIAL',
          currentPeriodEnd: trialEnd
        }
      });

      return { user, org, workspace };
    });

    await logAuditEvent(result.user.id, result.org.id, 'USER_REGISTERED', req, { email, orgName });

    res.json({ message: 'Registration successful! Active organization created with a Free Trial.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Registration failed due to database error' });
  }
});

// Login User
app.post('/api/auth/login', async (req, res) => {
  const { email, password, mfaCode } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(400).json({ error: 'Invalid email or password.' });

    // Account Lockout verification
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      return res.status(403).json({
        error: `Account locked due to multiple failed login attempts. Try again after ${user.lockedUntil.toLocaleTimeString()}`
      });
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      // Increment failed logins
      const newFailedCount = user.failedLogins + 1;
      let lockedUntil = null;
      if (newFailedCount >= 3) {
        lockedUntil = new Date(Date.now() + 5 * 60 * 1000); // 5 mins lockout
      }
      await prisma.user.update({
        where: { id: user.id },
        data: { failedLogins: newFailedCount, lockedUntil }
      });

      await logAuditEvent(user.id, null, 'LOGIN_FAILED', req, { email });

      return res.status(400).json({
        error: newFailedCount >= 3 
          ? 'Account locked for 5 minutes after 3 failed login attempts.' 
          : `Invalid credentials. Attempt ${newFailedCount}/3 before lock.`
      });
    }

    // Check MFA
    if (user.mfaEnabled) {
      if (!mfaCode) {
        return res.json({ mfaRequired: true, userId: user.id });
      }
      // Simple verification check: check if code is "123456" for mock simplicity
      if (mfaCode !== '123456' && mfaCode !== user.mfaSecret) {
        await logAuditEvent(user.id, null, 'LOGIN_MFA_FAILED', req, { email });
        return res.status(400).json({ error: 'Invalid MFA verification code.' });
      }
    }

    // Reset failed logins
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null }
    });

    // Create session details
    const token = jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: '7d' });
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const ipAddress = req.ip || req.connection.remoteAddress;
    const device = req.headers['user-agent'] || 'Desktop Chrome Browser';

    // Mock location
    const location = 'New York, US';

    await prisma.userSession.create({
      data: { userId: user.id, token, device, ipAddress, location, expiresAt }
    });

    // Get user organization mappings
    const userRoles = await prisma.userRole.findMany({
      where: { userId: user.id },
      include: { organization: true, role: true }
    });

    await logAuditEvent(user.id, userRoles[0]?.organizationId, 'USER_LOGIN', req, { email });

    res.json({
      token,
      user: { id: user.id, email: user.email, mfaEnabled: user.mfaEnabled },
      organizations: userRoles.map(ur => ({
        id: ur.organization.id,
        name: ur.organization.name,
        role: ur.role.name,
        branding: {
          primaryColor: ur.organization.primaryColor,
          secondaryColor: ur.organization.secondaryColor,
          logoUrl: ur.organization.logoUrl
        }
      }))
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server authentication exception' });
  }
} );

// Toggle MFA
app.post('/api/auth/mfa/toggle', authenticateToken, async (req, res) => {
  const { enable } = req.body;
  try {
    const mockSecret = Math.floor(100000 + Math.random() * 900000).toString(); // simple numeric secret
    await prisma.user.update({
      where: { id: req.user.id },
      data: {
        mfaEnabled: enable,
        mfaSecret: enable ? mockSecret : null
      }
    });

    await logAuditEvent(req.user.id, null, enable ? 'MFA_ENABLED' : 'MFA_DISABLED', req, {});
    res.json({
      message: enable ? 'MFA Enabled successfully.' : 'MFA Disabled successfully.',
      secret: enable ? mockSecret : null
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to configure MFA settings' });
  }
});

// Fetch Security Dashboard data
app.get('/api/auth/security-dashboard', authenticateToken, async (req, res) => {
  try {
    const sessions = await prisma.userSession.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' }
    });

    const audits = await prisma.auditLog.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      take: 15
    });

    res.json({ sessions, history: audits });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch security metadata' });
  }
});

// Revoke session token
app.post('/api/auth/sessions/revoke', authenticateToken, async (req, res) => {
  const { sessionId } = req.body;
  try {
    await prisma.userSession.delete({
      where: { id: sessionId, userId: req.user.id }
    });
    res.json({ message: 'Session revoked successfully.' });
  } catch (err) {
    res.status(500).json({ error: 'Session revocation failed' });
  }
});

// ==========================================
// 2. DYNAMIC RBAC MANAGEMENT
// ==========================================

// Get all roles in the organization (including systems)
app.get('/api/rbac/roles', authenticateToken, requirePermission('users:view'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const roles = await prisma.role.findMany({
      where: {
        OR: [
          { organizationId: null },
          { organizationId: orgId }
        ]
      },
      include: {
        permissions: {
          include: { permission: true }
        }
      }
    });
    res.json(roles);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve role list' });
  }
});

// Get all system permissions list
app.get('/api/rbac/permissions', authenticateToken, requirePermission('users:view'), async (req, res) => {
  try {
    const permissions = await prisma.permission.findMany({
      orderBy: { moduleCategory: 'asc' }
    });
    res.json(permissions);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch permission catalogs' });
  }
});

// Create Custom Role
app.post('/api/rbac/roles', authenticateToken, requirePermission('users:edit'), async (req, res) => {
  const { name, description, permissionCodes, inheritedRoleId } = req.body;
  const orgId = req.headers['x-organization-id'];

  if (!name) return res.status(400).json({ error: 'Role name is required' });

  try {
    const newRole = await prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          name,
          description,
          organizationId: orgId,
          inheritedRoleId,
          isSystem: false
        }
      });

      if (permissionCodes && permissionCodes.length > 0) {
        // Resolve permissions
        const perms = await tx.permission.findMany({
          where: { code: { in: permissionCodes } }
        });

        for (const p of perms) {
          await tx.rolePermission.create({
            data: { roleId: role.id, permissionId: p.id }
          });
        }
      }

      return role;
    });

    await logAuditEvent(req.user.id, orgId, 'ROLE_CREATE', req, { name, inheritedRoleId });
    res.json({ message: 'Role created successfully', role: newRole });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create role' });
  }
});

// Edit Role
app.put('/api/rbac/roles/:id', authenticateToken, requirePermission('users:edit'), async (req, res) => {
  const { name, description, permissionCodes, inheritedRoleId } = req.body;
  const orgId = req.headers['x-organization-id'];

  try {
    const role = await prisma.role.findFirst({
      where: { id: req.params.id, organizationId: orgId }
    });

    if (!role) return res.status(404).json({ error: 'Role not found or is a system-default role.' });

    await prisma.$transaction(async (tx) => {
      await tx.role.update({
        where: { id: role.id },
        data: { name, description, inheritedRoleId }
      });

      // Clear existing permissions mappings
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });

      if (permissionCodes && permissionCodes.length > 0) {
        const perms = await tx.permission.findMany({
          where: { code: { in: permissionCodes } }
        });
        for (const p of perms) {
          await tx.rolePermission.create({
            data: { roleId: role.id, permissionId: p.id }
          });
        }
      }
    });

    await logAuditEvent(req.user.id, orgId, 'ROLE_UPDATE', req, { roleId: role.id, name });
    res.json({ message: 'Role updated successfully.' });
  } catch (err) {
    res.status(500).json({ error: 'Role update failed' });
  }
});

// Delete Role
app.delete('/api/rbac/roles/:id', authenticateToken, requirePermission('users:edit'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const role = await prisma.role.findFirst({
      where: { id: req.params.id, organizationId: orgId }
    });

    if (!role) return res.status(404).json({ error: 'Role not found or is a system-default role.' });

    await prisma.role.delete({ where: { id: role.id } });
    await logAuditEvent(req.user.id, orgId, 'ROLE_DELETE', req, { roleName: role.name });

    res.json({ message: 'Role deleted successfully.' });
  } catch (err) {
    res.status(500).json({ error: 'Role deletion failed. Check if users are still assigned this role.' });
  }
});

// Clone Role
app.post('/api/rbac/roles/:id/clone', authenticateToken, requirePermission('users:edit'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const sourceRole = await prisma.role.findUnique({
      where: { id: req.params.id },
      include: { permissions: { include: { permission: true } } }
    });

    if (!sourceRole) return res.status(404).json({ error: 'Source role not found.' });

    const cloned = await prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          name: `${sourceRole.name} (Copy)`,
          description: sourceRole.description,
          organizationId: orgId,
          inheritedRoleId: sourceRole.inheritedRoleId,
          isSystem: false
        }
      });

      for (const p of sourceRole.permissions) {
        await tx.rolePermission.create({
          data: { roleId: role.id, permissionId: p.permissionId }
        });
      }
      return role;
    });

    await logAuditEvent(req.user.id, orgId, 'ROLE_CLONE', req, { fromRole: sourceRole.name });
    res.json({ message: 'Role cloned successfully.', role: cloned });
  } catch (err) {
    res.status(500).json({ error: 'Failed to clone role' });
  }
});

// Assign Role to User (handles expiry and temporary options)
app.post('/api/rbac/users/assign', authenticateToken, requirePermission('users:edit'), async (req, res) => {
  const { userEmail, roleId, expiresDays } = req.body;
  const orgId = req.headers['x-organization-id'];

  try {
    const targetUser = await prisma.user.findUnique({ where: { email: userEmail } });
    if (!targetUser) return res.status(404).json({ error: 'Target user not found.' });

    const role = await prisma.role.findFirst({
      where: {
        id: roleId,
        OR: [
          { organizationId: null },
          { organizationId: orgId }
        ]
      }
    });
    if (!role) return res.status(404).json({ error: 'Role not found.' });

    let expiresAt = null;
    let isTemporary = false;
    if (expiresDays && Number(expiresDays) > 0) {
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + Number(expiresDays));
      isTemporary = true;
    }

    await prisma.userRole.upsert({
      where: {
        userId_roleId_organizationId: {
          userId: targetUser.id,
          roleId: role.id,
          organizationId: orgId
        }
      },
      update: { expiresAt, isTemporary },
      create: {
        userId: targetUser.id,
        roleId: role.id,
        organizationId: orgId,
        expiresAt,
        isTemporary
      }
    });

    await logAuditEvent(req.user.id, orgId, 'USER_ROLE_ASSIGNED', req, {
      targetUser: userEmail,
      roleName: role.name,
      expiresAt
    });

    res.json({ message: `Role ${role.name} assigned to user successfully.` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Role assignment failed.' });
  }
});

// ==========================================
// 3. MULTI-TENANT & WORKSPACE MANAGEMENT
// ==========================================

// Create Workspace (Validates active subscription limit first)
app.post('/api/workspaces', authenticateToken, requirePermission('org:edit'), async (req, res) => {
  const { name, description } = req.body;
  const orgId = req.headers['x-organization-id'];

  if (!name) return res.status(400).json({ error: 'Workspace name is required.' });

  try {
    // Check dynamic Plan limits
    const sub = await prisma.subscription.findFirst({
      where: { organizationId: orgId, status: { in: ['ACTIVE', 'TRIAL'] } },
      include: { plan: { include: { limits: true } } }
    });

    const limitConfig = sub?.plan.limits.find(l => l.featureCode === 'LIMIT_WORKSPACES');
    const allowed = limitConfig ? limitConfig.limitValue : 1; // default to 1

    const currentCount = await prisma.workspace.count({ where: { organizationId: orgId } });
    if (currentCount >= allowed) {
      return res.status(403).json({
        error: `Limit reached: Your subscription plan (${sub?.plan.name}) only permits ${allowed} workspaces. Please upgrade your plan to create more.`
      });
    }

    const ws = await prisma.workspace.create({
      data: { organizationId: orgId, name, description }
    });

    await logAuditEvent(req.user.id, orgId, 'WORKSPACE_CREATE', req, { name });
    res.json({ message: 'Workspace created successfully.', workspace: ws });
  } catch (err) {
    res.status(500).json({ error: 'Failed to build workspace' });
  }
});

// List workspaces
app.get('/api/workspaces', authenticateToken, requirePermission('org:view'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const list = await prisma.workspace.findMany({
      where: { organizationId: orgId },
      include: { teams: true }
    });
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Workspace listing failed' });
  }
});

// Org Settings & Custom Branding Update
app.put('/api/organization/branding', authenticateToken, requirePermission('org:edit'), async (req, res) => {
  const { name, logoUrl, customDomain, primaryColor, secondaryColor } = req.body;
  const orgId = req.headers['x-organization-id'];

  try {
    // Check white label authorization limits
    const sub = await prisma.subscription.findFirst({
      where: { organizationId: orgId, status: { in: ['ACTIVE', 'TRIAL'] } },
      include: { plan: { include: { limits: true } } }
    });

    const isWhiteLabelAllowed = sub?.plan.limits.find(l => l.featureCode === 'ALLOW_WHITE_LABEL')?.limitValue === 1;

    const data = { name };
    if (isWhiteLabelAllowed) {
      if (logoUrl !== undefined) data.logoUrl = logoUrl;
      if (customDomain !== undefined) data.customDomain = customDomain;
      if (primaryColor !== undefined) data.primaryColor = primaryColor;
      if (secondaryColor !== undefined) data.secondaryColor = secondaryColor;
    } else {
      if (logoUrl || customDomain || primaryColor || secondaryColor) {
        return res.status(403).json({
          error: `Enterprise branding features (white-labeling, custom colors/domains) are locked on the ${sub?.plan.name || 'current'} subscription plan.`
        });
      }
    }

    const updated = await prisma.organization.update({
      where: { id: orgId },
      data
    });

    await logAuditEvent(req.user.id, orgId, 'ORGANIZATION_BRANDING_UPDATE', req, data);
    res.json({ message: 'Organization updated.', organization: updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update organization branding' });
  }
});

// Invite member to Organization (adds them dynamically to seed list)
app.post('/api/organization/invite', authenticateToken, requirePermission('users:create'), async (req, res) => {
  const { email, roleName } = req.body;
  const orgId = req.headers['x-organization-id'];

  if (!email || !roleName) return res.status(400).json({ error: 'Email and Role are required.' });

  try {
    // User plan limit validation
    const sub = await prisma.subscription.findFirst({
      where: { organizationId: orgId, status: { in: ['ACTIVE', 'TRIAL'] } },
      include: { plan: { include: { limits: true } } }
    });

    const limitConfig = sub?.plan.limits.find(l => l.featureCode === 'LIMIT_USERS');
    const allowed = limitConfig ? limitConfig.limitValue : 3;

    const currentCount = await prisma.userRole.count({ where: { organizationId: orgId } });
    if (currentCount >= allowed) {
      return res.status(403).json({
        error: `User Limit Reached: Your subscription plan restricts organization memberships to ${allowed}.`
      });
    }

    // Check if user exists, otherwise create a mock user
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      const salt = await bcrypt.genSalt(10);
      const randomPass = await bcrypt.hash('InvitePass@123', salt);
      user = await prisma.user.create({
        data: { email, passwordHash: randomPass, status: 'ACTIVE' }
      });
    }

    const role = await prisma.role.findFirst({
      where: {
        name: roleName,
        OR: [
          { organizationId: null },
          { organizationId: orgId }
        ]
      }
    });

    if (!role) return res.status(404).json({ error: 'Requested role does not exist.' });

    // Link user role inside organization
    await prisma.userRole.upsert({
      where: {
        userId_roleId_organizationId: { userId: user.id, roleId: role.id, organizationId: orgId }
      },
      update: {},
      create: { userId: user.id, roleId: role.id, organizationId: orgId }
    });

    // In-app log notification
    await prisma.notification.create({
      data: {
        userId: user.id,
        organizationId: orgId,
        title: 'Organization Invitation',
        message: `You were invited to join organization scope: ${orgId}`,
        channel: 'IN_APP'
      }
    });

    await logAuditEvent(req.user.id, orgId, 'MEMBER_INVITED', req, { email, roleName });
    res.json({ message: `Invitation successfully sent to ${email}.` });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to process member invitation' });
  }
});

// List organization members
app.get('/api/organization/members', authenticateToken, requirePermission('users:view'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const members = await prisma.userRole.findMany({
      where: { organizationId: orgId },
      include: {
        user: {
          select: { id: true, email: true, status: true, createdAt: true }
        },
        role: true
      }
    });
    res.json(members);
  } catch (err) {
    res.status(500).json({ error: 'Failed to query organization members' });
  }
});

// ==========================================
// 4. SUBSCRIPTION MANAGEMENT & BILLING
// ==========================================

// Get All Available Subscription Plans
app.get('/api/plans', async (req, res) => {
  try {
    const list = await prisma.plan.findMany({
      include: { limits: true }
    });
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve billing plans' });
  }
});

// Fetch active subscription for current organization
app.get('/api/subscription/active', authenticateToken, requirePermission('subscription:view'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const sub = await prisma.subscription.findFirst({
      where: { organizationId: orgId },
      include: {
        plan: { include: { limits: true } },
        addons: true
      }
    });
    res.json(sub);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch active subscription details' });
  }
});

// Checkout Coupon Code Validation
app.post('/api/billing/coupon/validate', authenticateToken, async (req, res) => {
  const { code } = req.body;
  try {
    const coupon = await prisma.coupon.findUnique({ where: { code } });
    if (!coupon) return res.status(404).json({ error: 'Coupon code not found' });
    if (coupon.expiryDate && coupon.expiryDate < new Date()) return res.status(400).json({ error: 'Coupon has expired' });
    if (coupon.usageLimit && coupon.timesUsed >= coupon.usageLimit) return res.status(400).json({ error: 'Coupon usage limit reached' });

    res.json(coupon);
  } catch (err) {
    res.status(500).json({ error: 'Error validating coupon' });
  }
});

// Upgrade or Downgrade Subscription (Implements dynamic proration)
app.post('/api/subscription/change', authenticateToken, requirePermission('subscription:edit'), async (req, res) => {
  const { targetPlanId, couponCode } = req.body;
  const orgId = req.headers['x-organization-id'];

  try {
    const targetPlan = await prisma.plan.findUnique({ where: { id: targetPlanId } });
    if (!targetPlan) return res.status(404).json({ error: 'Requested plan not found.' });

    const currentSub = await prisma.subscription.findFirst({
      where: { organizationId: orgId },
      include: { plan: true }
    });

    if (!currentSub) return res.status(400).json({ error: 'No active subscription found.' });

    // Calculate Proration Credits
    const now = new Date();
    const cycleEnd = new Date(currentSub.currentPeriodEnd);
    const cycleStart = new Date(currentSub.startDate);
    const totalDays = Math.ceil((cycleEnd - cycleStart) / (1000 * 60 * 60 * 24)) || 30;
    const remainingDays = Math.ceil((cycleEnd - now) / (1000 * 60 * 60 * 24));
    
    // Remaining value of old plan (Credit)
    let unusedValue = 0;
    if (currentSub.status === 'ACTIVE' && currentSub.plan.basePrice > 0) {
      unusedValue = (currentSub.plan.basePrice / totalDays) * Math.max(0, remainingDays);
    }

    // Coupon discount logic
    let discount = 0;
    if (couponCode) {
      const coupon = await prisma.coupon.findUnique({ where: { code: couponCode } });
      if (coupon) {
        if (coupon.discountType === 'PERCENT') {
          discount = (targetPlan.basePrice * coupon.discountValue) / 100;
        } else {
          discount = coupon.discountValue;
        }
        await prisma.coupon.update({
          where: { id: coupon.id },
          data: { timesUsed: { increment: 1 } }
        });
      }
    }

    // Due Payment calculation
    const proratedCharge = Math.max(0, targetPlan.basePrice - unusedValue - discount);

    // Update Subscription
    const newPeriodEnd = new Date();
    newPeriodEnd.setDate(newPeriodEnd.getDate() + (targetPlan.billingCycle === 'ANNUAL' ? 365 : 30));

    const updatedSub = await prisma.subscription.update({
      where: { id: currentSub.id },
      data: {
        planId: targetPlan.id,
        status: targetPlan.basePrice > 0 ? 'ACTIVE' : 'TRIAL',
        startDate: now,
        currentPeriodEnd: newPeriodEnd,
        pauseDate: null
      }
    });

    // Generate billing payment event
    const payment = await prisma.payment.create({
      data: {
        subscriptionId: updatedSub.id,
        amount: proratedCharge,
        status: 'SUCCESS',
        paymentMethod: 'CARD',
        transactionId: 'prorata_' + Math.random().toString(36).substr(2, 9)
      }
    });

    // Auto Invoice Creation
    const taxRate = 18.0; // 18% Tax rules standard
    const taxAmount = (proratedCharge * taxRate) / 100;
    const totalInvoice = proratedCharge + taxAmount;

    await prisma.invoice.create({
      data: {
        organizationId: orgId,
        subscriptionId: updatedSub.id,
        paymentId: payment.id,
        invoiceNumber: 'INV-' + Date.now().toString().slice(-6),
        subtotal: proratedCharge,
        taxRate,
        taxAmount,
        discountAmount: discount,
        total: totalInvoice,
        status: 'PAID'
      }
    });

    await logAuditEvent(req.user.id, orgId, 'SUBSCRIPTION_CHANGE', req, {
      from: currentSub.plan.name,
      to: targetPlan.name,
      proratedCharge
    });

    res.json({
      message: `Successfully changed plan to ${targetPlan.name}. Paid prorated amount: $${proratedCharge.toFixed(2)}`,
      subscription: updatedSub
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Subscription change execution failed' });
  }
});

// Pause / Resume Subscriptions
app.post('/api/subscription/pause', authenticateToken, requirePermission('subscription:edit'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const sub = await prisma.subscription.findFirst({ where: { organizationId: orgId } });
    if (!sub) return res.status(404).json({ error: 'Subscription not found' });

    const status = sub.status === 'PAUSED' ? 'ACTIVE' : 'PAUSED';
    const pauseDate = status === 'PAUSED' ? new Date() : null;

    const updated = await prisma.subscription.update({
      where: { id: sub.id },
      data: { status, pauseDate }
    });

    await logAuditEvent(req.user.id, orgId, status === 'PAUSED' ? 'SUBSCRIPTION_PAUSED' : 'SUBSCRIPTION_RESUMED', req, {});
    res.json({ message: `Subscription is now ${status}`, subscription: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update subscription state' });
  }
});

// Add extra User/Storage packs
app.post('/api/subscription/addons', authenticateToken, requirePermission('subscription:edit'), async (req, res) => {
  const { addonCode, quantity } = req.body;
  const orgId = req.headers['x-organization-id'];

  if (!addonCode || !quantity) return res.status(400).json({ error: 'Addon code and quantity are required.' });

  try {
    const sub = await prisma.subscription.findFirst({ where: { organizationId: orgId } });
    if (!sub) return res.status(404).json({ error: 'Active subscription missing' });

    const unitPrice = addonCode === 'ADDON_USERS' ? 5.00 : 10.00; // $5 per user, $10 per storage unit
    const totalCost = unitPrice * Number(quantity);

    const addon = await prisma.subscriptionAddon.upsert({
      where: {
        subscriptionId_addonCode: { subscriptionId: sub.id, addonCode }
      },
      update: {
        quantity: { increment: Number(quantity) },
        price: { increment: totalCost }
      },
      create: {
        subscriptionId: sub.id,
        addonCode,
        quantity: Number(quantity),
        price: totalCost
      }
    });

    // Write audit details & invoice billing trigger
    await prisma.payment.create({
      data: {
        subscriptionId: sub.id,
        amount: totalCost,
        status: 'SUCCESS',
        paymentMethod: 'CARD',
        transactionId: 'addon_' + Math.random().toString(36).substr(2, 9)
      }
    });

    await logAuditEvent(req.user.id, orgId, 'SUBSCRIPTION_ADDON_BUY', req, { addonCode, quantity });
    res.json({ message: 'Addon pack purchased successfully', addon });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Addon purchase failed' });
  }
});

// ==========================================
// 5. INVOICES & BILLING OPERATIONS
// ==========================================

// Get Invoice List for Organization
app.get('/api/billing/invoices', authenticateToken, requirePermission('billing:view'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const list = await prisma.invoice.findMany({
      where: { organizationId: orgId },
      include: { payment: true },
      orderBy: { createdAt: 'desc' }
    });
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Failed to read invoice list' });
  }
});

// Process Partial or Full Refund (Admin/Super-Admin only)
app.post('/api/billing/invoices/:id/refund', authenticateToken, requirePermission('billing:manage'), async (req, res) => {
  const { amount, reason } = req.body;
  const orgId = req.headers['x-organization-id'];

  try {
    const invoice = await prisma.invoice.findFirst({
      where: { id: req.params.id, organizationId: orgId },
      include: { payment: true }
    });

    if (!invoice || !invoice.payment) {
      return res.status(404).json({ error: 'Invoice or associated payment record not found.' });
    }

    if (invoice.payment.status === 'REFUNDED') {
      return res.status(400).json({ error: 'Payment is already fully refunded.' });
    }

    const refundAmount = Number(amount) || invoice.total;

    if (refundAmount > invoice.payment.amount - invoice.payment.refundAmount) {
      return res.status(400).json({ error: 'Refund amount exceeds maximum paid balance.' });
    }

    const newRefundTotal = invoice.payment.refundAmount + refundAmount;
    const finalStatus = newRefundTotal >= invoice.payment.amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

    await prisma.$transaction([
      prisma.payment.update({
        where: { id: invoice.payment.id },
        data: { refundAmount: newRefundTotal, status: finalStatus, refundReason: reason }
      }),
      prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: 'VOIDED' }
      })
    ]);

    await logAuditEvent(req.user.id, orgId, 'PAYMENT_REFUNDED', req, { invoiceId: invoice.id, refundAmount });
    res.json({ message: `Refund processed successfully: $${refundAmount.toFixed(2)} refunded.` });
  } catch (err) {
    res.status(500).json({ error: 'Failed to execute refund transaction' });
  }
});

// Trigger Mock Payment Retry (Simulating webhook failed updates)
app.post('/api/billing/retry', authenticateToken, requirePermission('billing:edit'), async (req, res) => {
  const { paymentId } = req.body;
  try {
    const pay = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!pay) return res.status(404).json({ error: 'Payment entry not found' });

    // Mock randomizing retry success/failure
    const outcome = Math.random() > 0.3 ? 'SUCCESS' : 'FAILED';
    await prisma.payment.update({
      where: { id: pay.id },
      data: { status: outcome }
    });

    res.json({ message: `Payment retry simulated: State resolved to ${outcome}` });
  } catch (err) {
    res.status(500).json({ error: 'Payment retry mock processing failed' });
  }
});

// ==========================================
// 6. USAGE RECORDS & METRICS METERING
// ==========================================

// Add Usage Event (API hits, storage edits, etc.)
app.post('/api/usage/log', authenticateToken, requirePermission('org:edit'), async (req, res) => {
  const { workspaceId, metricCode, value } = req.body;
  const orgId = req.headers['x-organization-id'];

  if (!metricCode || value === undefined) {
    return res.status(400).json({ error: 'metricCode and value parameters required' });
  }

  try {
    const record = await prisma.usageRecord.create({
      data: {
        organizationId: orgId,
        workspaceId,
        metricCode,
        value: Number(value)
      }
    });

    // Check if usage goes beyond limits to emit warnings
    const sub = await prisma.subscription.findFirst({
      where: { organizationId: orgId, status: { in: ['ACTIVE', 'TRIAL'] } },
      include: { plan: { include: { limits: true } } }
    });

    const limitMapping = {
      'API_CALLS': 'LIMIT_API_CALLS',
      'STORAGE_BYTES': 'LIMIT_STORAGE_GB',
      'ACTIVE_USERS': 'LIMIT_USERS'
    };

    const limitKey = limitMapping[metricCode];
    if (limitKey && sub) {
      const limitConfig = sub.plan.limits.find(l => l.featureCode === limitKey);
      if (limitConfig) {
        let limitVal = limitConfig.limitValue;
        if (metricCode === 'STORAGE_BYTES') {
          limitVal = limitVal * 1024 * 1024 * 1024; // convert GB to bytes
        }

        // Sum current usage
        const totalUsage = await prisma.usageRecord.aggregate({
          where: { organizationId: orgId, metricCode },
          _sum: { value: true }
        });

        const currentTotal = totalUsage._sum.value || 0;
        if (currentTotal >= limitVal * 0.9) { // 90% warning
          // Generate notification
          await prisma.notification.create({
            data: {
              userId: req.user.id,
              organizationId: orgId,
              title: `Limit Warning: ${metricCode}`,
              message: `Your usage for ${metricCode} (${(currentTotal / (metricCode === 'STORAGE_BYTES' ? 1024*1024*1024 : 1)).toFixed(1)}) has reached 90% of your plan limit (${limitConfig.limitValue}).`,
              channel: 'IN_APP'
            }
          });
        }
      }
    }

    res.json({ message: 'Usage logged successfully.', record });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to write usage record' });
  }
});

// Fetch usage records details
app.get('/api/usage/summary', authenticateToken, requirePermission('org:view'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const records = await prisma.usageRecord.findMany({
      where: { organizationId: orgId },
      orderBy: { timestamp: 'desc' },
      take: 100
    });

    // Aggregate values
    const apiAgg = await prisma.usageRecord.aggregate({
      where: { organizationId: orgId, metricCode: 'API_CALLS' },
      _sum: { value: true }
    });
    const storageAgg = await prisma.usageRecord.aggregate({
      where: { organizationId: orgId, metricCode: 'STORAGE_BYTES' },
      _sum: { value: true }
    });
    const usersCount = await prisma.userRole.count({ where: { organizationId: orgId } });

    res.json({
      history: records,
      aggregates: {
        apiCalls: apiAgg._sum.value || 0,
        storageBytes: storageAgg._sum.value || 0,
        activeUsers: usersCount
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch usage metrics summary' });
  }
});

// ==========================================
// 7. AI ENGINE (FORECASTING & CHATBOT HELP)
// ==========================================

// AI Usage Forecasting Engine (Implements regression prediction)
app.get('/api/ai/forecast', authenticateToken, requirePermission('analytics:view'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const apiUsage = await prisma.usageRecord.findMany({
      where: { organizationId: orgId, metricCode: 'API_CALLS' },
      orderBy: { timestamp: 'asc' }
    });

    // Simple Linear Regression algorithm
    // y = mx + c
    let forecastedApiCalls = 50000; // default backup prediction
    if (apiUsage.length >= 2) {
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

      // Predict next step (n + 1)
      forecastedApiCalls = Math.max(0, slope * (n + 1) + intercept);
    }

    // Churn Prediction scoring (based on activity logs & usage frequency)
    const loginCount = await prisma.auditLog.count({
      where: { organizationId: orgId, eventType: 'USER_LOGIN' }
    });

    const isTrial = await prisma.subscription.findFirst({
      where: { organizationId: orgId, status: 'TRIAL' }
    });

    let churnRisk = 'LOW';
    let riskPercentage = 15;

    if (loginCount < 3) {
      churnRisk = 'HIGH';
      riskPercentage = 75;
    } else if (loginCount < 7 || isTrial) {
      churnRisk = 'MEDIUM';
      riskPercentage = 45;
    }

    res.json({
      forecasting: {
        metric: 'API_CALLS',
        nextMonthPrediction: Math.round(forecastedApiCalls),
        dataPointsAnalyzed: apiUsage.length
      },
      churnAnalysis: {
        churnRisk,
        riskPercentage,
        recommendation: churnRisk === 'HIGH' 
          ? 'Urgent: Low activity logged. Suggest reaching out with feature guides or coupon offers.'
          : 'Stabilized account interaction.'
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'AI Prediction engine fault' });
  }
});

// Interactive AI Billing Chat assistant
app.post('/api/ai/assistant/chat', authenticateToken, async (req, res) => {
  const { query } = req.body;
  const orgId = req.headers['x-organization-id'];

  if (!query) return res.status(400).json({ error: 'Chat query is empty.' });

  try {
    // Collect context data to build context-aware AI answers
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      include: {
        subscriptions: { include: { plan: { include: { limits: true } } } }
      }
    });

    const sub = org?.subscriptions[0];
    const userCount = await prisma.userRole.count({ where: { organizationId: orgId } });
    
    const usageSums = await prisma.usageRecord.groupBy({
      by: ['metricCode'],
      where: { organizationId: orgId },
      _sum: { value: true }
    });

    const apiCalls = usageSums.find(u => u.metricCode === 'API_CALLS')?._sum.value || 0;
    const storageBytes = usageSums.find(u => u.metricCode === 'STORAGE_BYTES')?._sum.value || 0;
    const storageGB = (storageBytes / (1024 * 1024 * 1024)).toFixed(2);

    // Dynamic additional context
    const userDb = await prisma.user.findUnique({ where: { id: req.user.id } });
    const workspaces = await prisma.workspace.findMany({ where: { organizationId: orgId } });
    const invoices = await prisma.invoice.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' }
    });
    const activeSessionsCount = await prisma.userSession.count({ where: { userId: req.user.id } });

    // Plan limits
    const apiLimit = sub?.plan.limits.find(l => l.featureCode === 'LIMIT_API_CALLS')?.limitValue || 10000;
    const storageLimit = sub?.plan.limits.find(l => l.featureCode === 'LIMIT_STORAGE_GB')?.limitValue || 5;
    const usersLimit = sub?.plan.limits.find(l => l.featureCode === 'LIMIT_USERS')?.limitValue || 5;
    const workspaceLimit = sub?.plan.limits.find(l => l.featureCode === 'LIMIT_WORKSPACES')?.limitValue || 3;

    const lowercase = query.toLowerCase();
    let reply = "";

    // Simulated LLM context responses
    if (lowercase.includes('recommend') || lowercase.includes('plan') || lowercase.includes('upgrade')) {
      reply = `Based on your metrics (${userCount} active users, ${apiCalls} API calls, and ${storageGB} GB of file storage), I recommend upgrading to the **Growth Plan** if you plan to scale. The Growth Plan offers 10 user seats and up to 20 GB of storage, which fully covers your current usage footprint while giving you headroom.`;
    } else if (lowercase.includes('bill') || lowercase.includes('cost') || lowercase.includes('charge') || lowercase.includes('invoice') || lowercase.includes('payment') || lowercase.includes('receipt')) {
      const billAmount = sub ? sub.plan.basePrice : 0;
      if (invoices.length === 0) {
        reply = `No invoices have been generated yet for **${org?.name || 'your organization'}**. Your upcoming subscription renewal will draft **$${billAmount.toFixed(2)}** on ${sub ? new Date(sub.currentPeriodEnd).toLocaleDateString() : 'N/A'} for the **${sub?.plan.name || 'Free Trial'}** plan.`;
      } else {
        const totalBilled = invoices.reduce((acc, inv) => acc + inv.amount, 0);
        const lastInv = invoices[0];
        reply = `You have **${invoices.length}** invoices on record for **${org?.name || 'your organization'}** totaling **$${totalBilled.toFixed(2)}**.\n\n` +
          `- **Latest Invoice:** $${lastInv.amount.toFixed(2)} (Status: **${lastInv.status}**), issued on ${new Date(lastInv.createdAt).toLocaleDateString()}.\n` +
          `- **Next Payment:** $${billAmount.toFixed(2)} scheduled for ${sub ? new Date(sub.currentPeriodEnd).toLocaleDateString() : 'N/A'}.`;
      }
    } else if (lowercase.includes('optimize') || lowercase.includes('spending') || lowercase.includes('save')) {
      reply = `Optimization Advice: You currently have unused workspace allocations. You can save up to 15% by migrating from monthly billing cycles to the **Annual Cycle** options on your dashboard settings, or by cleaning up workspaces that haven't registered logins in 14 days.`;
    } else if (lowercase.includes('workspace') || lowercase.includes('project')) {
      if (workspaces.length === 0) {
        reply = `You currently have no workspaces configured under **${org?.name || 'your organization'}**. You can create one by navigating to the *Workspaces* section. Your plan allows up to **${workspaceLimit}** workspaces.`;
      } else {
        reply = `You have **${workspaces.length}** workspaces under **${org?.name || 'your organization'}** (out of **${workspaceLimit}** allowed by your plan):\n\n` +
          workspaces.map((w, i) => `- **${w.name}** — ${w.description || 'No description provided.'}`).join('\n') +
          `\n\nNeed to add more? You can create a new workspace as long as you stay within your limit of **${workspaceLimit}**.`;
      }
    } else if (lowercase.includes('limit') || lowercase.includes('restriction') || lowercase.includes('usage')) {
      const apiPct = ((apiCalls / apiLimit) * 100).toFixed(1);
      const storagePct = ((storageGB / storageLimit) * 100).toFixed(1);
      const userPct = ((userCount / usersLimit) * 100).toFixed(1);
      const wsPct = ((workspaces.length / workspaceLimit) * 100).toFixed(1);

      reply = `Here is the real-time resource utilization report for **${org?.name || 'your organization'}** (Plan: **${sub?.plan.name || 'Free Trial'}**):
  
- 👥 **Users:** ${userCount} / ${usersLimit} seats used (${userPct}%)
- 📁 **Workspaces:** ${workspaces.length} / ${workspaceLimit} workspaces (${wsPct}%)
- ⚡ **API Requests:** ${apiCalls.toLocaleString()} / ${apiLimit.toLocaleString()} calls (${apiPct}%)
- 💾 **Storage:** ${storageGB} GB / ${storageLimit} GB (${storagePct}%)
  
${(apiPct >= 90 || storagePct >= 90 || userPct >= 90 || wsPct >= 90) ? '⚠️ **Warning:** You are nearing limits in one or more resource categories. I recommend upgrading your plan.' : '✅ Your resource consumption is healthy and well within limits.'}`;
    } else if (lowercase.includes('security') || lowercase.includes('mfa') || lowercase.includes('session') || lowercase.includes('login') || lowercase.includes('secure')) {
      reply = `Here is your security status audit:
- 🛡️ **MFA (Multi-Factor Authentication):** ${userDb?.mfaEnabled ? '✅ **Enabled**' : '⚠️ **Disabled** (We strongly advise turning on MFA in the Team profile footer)'}
- 💻 **Active Sessions:** **${activeSessionsCount}** session(s) active on this account
- 🔑 **Account Status:** **ACTIVE**
  
If you suspect unauthorized access, click the **🚪 Revoke** button under the security logs view to instantly kill old device sessions.`;
    } else {
      reply = `Hello **${userDb?.email || 'there'}**! 👋 I am your database-connected AI SaaS Assistant. 

Here is a snapshot of **${org?.name || 'your organization'}**:
- 🏢 **Organization:** ${org?.name || 'N/A'}
- 📦 **Plan:** ${sub?.plan.name || 'Free Trial'}
- 📁 **Workspaces:** ${workspaces.length} active
- 🛡️ **MFA Status:** ${userDb?.mfaEnabled ? '✅ Enabled' : '❌ Disabled'}

Try asking me:
- *"Show my current limits"*
- *"List my workspaces"*
- *"Analyze my invoices"*
- *"Recommend a plan upgrade"*
- *"How secure is my account?"*`;
    }

    res.json({ reply });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'AI Chat assistance failed.' });
  }
});

// ==========================================
// 8. AUDIT LOGS & SYSTEM REPORTS
// ==========================================

app.get('/api/audit-logs', authenticateToken, requirePermission('audit:view'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  const { eventType, search } = req.query;

  try {
    const where = { organizationId: orgId };
    if (eventType) where.eventType = eventType;
    if (search) {
      where.details = { contains: String(search) };
    }

    const list = await prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100
    });

    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve audits' });
  }
});

// ==========================================
// 9. SUPER-ADMIN CONTROL PANEL
// ==========================================

// Global administrative panel for system health and status monitoring
app.get('/api/super-admin/dashboard', authenticateToken, requirePermission('billing:manage'), async (req, res) => {
  try {
    const orgsCount = await prisma.organization.count();
    const usersCount = await prisma.user.count();
    const revenueSum = await prisma.payment.aggregate({
      where: { status: 'SUCCESS' },
      _sum: { amount: true }
    });
    
    // Growth over time
    const payments = await prisma.payment.findMany({
      where: { status: 'SUCCESS' },
      orderBy: { createdAt: 'asc' }
    });

    const activeOrgs = await prisma.organization.findMany({
      include: {
        subscriptions: { include: { plan: true } }
      }
    });

    res.json({
      health: {
        status: 'HEALTHY',
        database: 'CONNECTED',
        uptime: process.uptime()
      },
      stats: {
        totalOrganizations: orgsCount,
        totalUsers: usersCount,
        totalRevenue: revenueSum._sum.amount || 0
      },
      organizationsList: activeOrgs,
      recentPayments: payments.slice(-10)
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to compile admin stats summary' });
  }
});

// API Key Management Routes
app.post('/api/settings/apikeys', authenticateToken, requirePermission('settings:edit'), async (req, res) => {
  const { name, permissions } = req.body;
  const orgId = req.headers['x-organization-id'];

  try {
    const rawKey = 'sk_' + Math.random().toString(36).substr(2, 24);
    const hashedKey = await bcrypt.hash(rawKey, 10);
    const keyPrefix = rawKey.substring(0, 7);

    const apiKey = await prisma.apiKey.create({
      data: {
        organizationId: orgId,
        name,
        keyPrefix,
        hashedKey,
        permissions: permissions || 'read'
      }
    });

    res.json({
      message: 'API Key generated successfully. Save this code now; it will not be shown again!',
      rawKey,
      apiKey
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate API Key' });
  }
});

app.get('/api/settings/apikeys', authenticateToken, requirePermission('settings:view'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const keys = await prisma.apiKey.findMany({ where: { organizationId: orgId } });
    res.json(keys);
  } catch (err) {
    res.status(500).json({ error: 'Failed to list API keys' });
  }
});

app.delete('/api/settings/apikeys/:id', authenticateToken, requirePermission('settings:edit'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    await prisma.apiKey.delete({
      where: { id: req.params.id, organizationId: orgId }
    });
    res.json({ message: 'API key revoked.' });
  } catch (err) {
    res.status(500).json({ error: 'Revoking key failed' });
  }
});

// Dynamic Settings Management Endpoint
app.get('/api/settings/branding', authenticateToken, requirePermission('settings:view'), async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { primaryColor: true, secondaryColor: true, logoUrl: true, customDomain: true, name: true }
    });
    res.json(org);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve settings' });
  }
});

// GDPR Download Center
app.post('/api/settings/gdpr/export', authenticateToken, async (req, res) => {
  try {
    const data = await prisma.user.findUnique({
      where: { id: req.user.id },
      include: {
        sessions: true,
        userRoles: { include: { role: true, organization: true } }
      }
    });
    res.json({
      exportTimestamp: new Date(),
      warning: 'Contains personal identifiable information (PII). Keep secure.',
      data
    });
  } catch (err) {
    res.status(500).json({ error: 'GDPR export compilation failed' });
  }
});

// Notifications preferences endpoints
app.get('/api/notifications', authenticateToken, async (req, res) => {
  const orgId = req.headers['x-organization-id'];
  try {
    const list = await prisma.notification.findMany({
      where: { userId: req.user.id, organizationId: orgId },
      orderBy: { createdAt: 'desc' }
    });
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: 'Failed to retrieve notification records' });
  }
});

app.post('/api/notifications/:id/read', authenticateToken, async (req, res) => {
  try {
    await prisma.notification.update({
      where: { id: req.params.id, userId: req.user.id },
      data: { status: 'READ' }
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark notification as read' });
  }
});

// Catch-all route to serve Frontend SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Role-Based SaaS Billing server is running on http://localhost:${PORT}`);
});
