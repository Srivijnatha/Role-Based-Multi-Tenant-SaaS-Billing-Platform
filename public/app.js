/* ==========================================================================
   ROLE-BASED MULTI-TENANT SAAS BILLING PORTAL CLIENT APPLICATION (SPA)
   ========================================================================== */

// Global Application State
const state = {
  token: sessionStorage.getItem('token') || null,
  user: JSON.parse(sessionStorage.getItem('user')) || null,
  organizations: JSON.parse(sessionStorage.getItem('organizations')) || [],
  activeOrgId: sessionStorage.getItem('activeOrgId') || null,
  activeWorkspaceId: sessionStorage.getItem('activeWorkspaceId') || null,
  workspaces: [],
  currentView: 'dashboard',
  permissions: new Set()
};

// ==========================================
// TOAST NOTIFICATIONS SYSTEM
// ==========================================
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  
  let icon = 'ℹ️';
  if (type === 'success') icon = '✅';
  if (type === 'danger') icon = '🚨';
  if (type === 'warning') icon = '⚠️';

  toast.innerHTML = `<span>${icon}</span> <span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// ==========================================
// AUTHENTICATED REQUEST FETCH HELPER
// ==========================================
async function apiRequest(url, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers
  };

  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }
  if (state.activeOrgId) {
    headers['x-organization-id'] = state.activeOrgId;
  }

  const response = await fetch(url, { ...options, headers });
  
  if (response.status === 401) {
    // Session expired
    handleLogout();
    showToast('Your session has expired. Please log in again.', 'warning');
    throw new Error('Unauthorized');
  }

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

// ==========================================
// AUTHENTICATION CONTROLLER
// ==========================================
function initAuth() {
  const container = document.getElementById('auth-container');
  container.innerHTML = `
    <div class="auth-card">
      <div class="auth-header">
        <h2 class="auth-logo gold-gradient-text" style="font-size: 1.6rem; line-height: 1.3;">Role-Based Multi-Tenant SaaS Billing Platform</h2>
        <p id="auth-subtitle"></p>
      </div>

      <!-- Login / Register Form -->
      <form id="auth-form" autocomplete="off">
        <div class="form-group" id="org-group" style="display:none;">
          <label for="reg-org">Organization Name</label>
          <input type="text" id="reg-org" class="input-field" placeholder="Acme Inc" autocomplete="off">
        </div>
        <div class="form-group">
          <label for="auth-email">Email Address</label>
          <input type="email" id="auth-email" class="input-field" placeholder="admin@saasportal.com" autocomplete="off" readonly onfocus="this.removeAttribute('readonly')" onpointerdown="this.removeAttribute('readonly')" required>
        </div>
        <div class="form-group">
          <label for="auth-password">Password</label>
          <input type="password" id="auth-password" class="input-field" placeholder="••••••••" autocomplete="new-password" readonly onfocus="this.removeAttribute('readonly')" onpointerdown="this.removeAttribute('readonly')" required>
        </div>
        <div class="form-group" id="mfa-group" style="display:none;">
          <label for="mfa-code">MFA Verification Code</label>
          <input type="text" id="mfa-code" class="input-field" placeholder="123456 (or dynamic code)" autocomplete="off">
        </div>

        <button type="submit" id="auth-submit-btn" class="btn-primary">Sign In</button>
      </form>

      <div class="auth-footer">
        <p id="toggle-auth-text">Don't have an account? <span class="auth-link" id="toggle-auth-link">Create organization account</span></p>
      </div>
    </div>
  `;

  let mode = 'login';
  const form = document.getElementById('auth-form');
  const orgGroup = document.getElementById('org-group');
  const mfaGroup = document.getElementById('mfa-group');
  const subtitle = document.getElementById('auth-subtitle');
  const submitBtn = document.getElementById('auth-submit-btn');
  const toggleLink = document.getElementById('toggle-auth-link');

  toggleLink.addEventListener('click', () => {
    if (mode === 'login') {
      mode = 'register';
      orgGroup.style.display = 'block';
      mfaGroup.style.display = 'none';
      subtitle.innerText = 'Register your organization and begin trial';
      submitBtn.innerText = 'Register Plan';
      toggleLink.innerText = 'Back to login';
    } else {
      mode = 'login';
      orgGroup.style.display = 'none';
      mfaGroup.style.display = 'none';
      subtitle.innerText = '';
      submitBtn.innerText = 'Sign In';
      toggleLink.innerText = 'Create organization account';
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('auth-email').value;
    const password = document.getElementById('auth-password').value;
    const orgName = document.getElementById('reg-org').value;
    const mfaCode = document.getElementById('mfa-code').value;

    try {
      if (mode === 'register') {
        const response = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, orgName })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Registration failed');

        showToast(data.message, 'success');
        mode = 'login';
        orgGroup.style.display = 'none';
        subtitle.innerText = 'Login credentials created successfully!';
        submitBtn.innerText = 'Sign In';
        toggleLink.innerText = 'Create organization account';
      } else {
        const response = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, mfaCode })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Login failed');

        if (data.mfaRequired) {
          mfaGroup.style.display = 'block';
          showToast('MFA code required to proceed.', 'warning');
          return;
        }

        // Store Session Details
        state.token = data.token;
        state.user = data.user;
        state.organizations = data.organizations;
        state.activeOrgId = data.organizations[0]?.id || null;

        sessionStorage.setItem('token', data.token);
        sessionStorage.setItem('user', JSON.stringify(data.user));
        sessionStorage.setItem('organizations', JSON.stringify(data.organizations));
        sessionStorage.setItem('activeOrgId', state.activeOrgId);

        showToast(`Welcome back, ${data.user.email}!`, 'success');
        document.getElementById('auth-container').classList.add('hidden');
        document.getElementById('app-container').classList.remove('hidden');

        await handleLoginSuccess();
      }
    } catch (err) {
      showToast(err.message, 'danger');
    }
  });
}

function handleLogout() {
  state.token = null;
  state.user = null;
  state.organizations = [];
  state.activeOrgId = null;
  state.activeWorkspaceId = null;
  state.workspaces = [];

  sessionStorage.clear();

  document.getElementById('app-container').classList.add('hidden');
  document.getElementById('auth-container').classList.remove('hidden');
  initAuth();
}

// ==========================================
// SESSION LOGIN INITIALIZATION
// ==========================================
async function handleLoginSuccess() {
  setupSwitchers();
  await loadWorkspaces();
  await loadPermissions();
  renderCurrentView();
  loadNotifications();
  setupThemeBranding();
}

function setupSwitchers() {
  const orgSelect = document.getElementById('org-select');
  orgSelect.innerHTML = state.organizations
    .map(o => `<option value="${o.id}" ${o.id === state.activeOrgId ? 'selected' : ''}>${o.name}</option>`)
    .join('');

  orgSelect.onchange = async (e) => {
    state.activeOrgId = e.target.value;
    sessionStorage.setItem('activeOrgId', state.activeOrgId);
    
    // update state organization details
    const activeDetails = state.organizations.find(o => o.id === state.activeOrgId);
    if (activeDetails) {
      document.getElementById('sidebar-org-name').innerText = activeDetails.name;
      document.getElementById('user-role-badge').innerText = activeDetails.role;
    }

    await loadWorkspaces();
    await loadPermissions();
    setupThemeBranding();
    renderCurrentView();
    showToast('Switched organization scope.', 'info');
  };

  // Configure user details footer
  document.getElementById('sidebar-user-email').innerText = state.user.email;
  document.getElementById('header-avatar-initials').innerText = state.user.email.substring(0,2).toUpperCase();
  document.getElementById('mfa-status-badge').innerText = state.user.mfaEnabled ? 'MFA: Enabled' : 'MFA: Disabled';
}

async function loadWorkspaces() {
  if (!state.activeOrgId) return;
  try {
    const list = await apiRequest('/api/workspaces');
    state.workspaces = list;
    
    const wsSelect = document.getElementById('workspace-select');
    if (list.length > 0) {
      wsSelect.innerHTML = list
        .map(w => `<option value="${w.id}">${w.name}</option>`)
        .join('');
      state.activeWorkspaceId = list[0].id;
    } else {
      wsSelect.innerHTML = '<option value="">No Workspaces</option>';
      state.activeWorkspaceId = null;
    }

    wsSelect.onchange = (e) => {
      state.activeWorkspaceId = e.target.value;
      renderCurrentView();
    };
  } catch (err) {
    showToast('Failed to load workspaces', 'danger');
  }
}

async function loadPermissions() {
  if (!state.activeOrgId) return;
  try {
    // Fetch user roles & mapping details to extract permissions
    const roles = await apiRequest('/api/rbac/roles');
    const activeRoleName = state.organizations.find(o => o.id === state.activeOrgId)?.role;
    const activeRole = roles.find(r => r.name === activeRoleName);

    state.permissions = new Set();
    if (activeRole) {
      activeRole.permissions.forEach(p => state.permissions.add(p.permission.code));
    }
    
    // Toggle super admin option visibility
    const superAdminItem = document.getElementById('nav-item-superadmin');
    if (activeRoleName === 'Super Admin') {
      superAdminItem.classList.remove('hidden');
    } else {
      superAdminItem.classList.add('hidden');
    }
  } catch (err) {
    console.error(err);
  }
}

function setupThemeBranding() {
  const activeOrg = state.organizations.find(o => o.id === state.activeOrgId);
  if (activeOrg && activeOrg.branding) {
    const root = document.documentElement;
    root.style.setProperty('--gold-primary', activeOrg.branding.primaryColor || '#D4AF37');
    
    // set organization name
    document.getElementById('sidebar-org-name').innerText = activeOrg.name;
    document.getElementById('user-role-badge').innerText = activeOrg.role;
  }
}

// ==========================================
// SPA ROUTER
// ==========================================
const views = {};

function initRouter() {
  const navLinks = document.querySelectorAll('.sidebar-nav a');
  navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      navLinks.forEach(l => l.classList.remove('active'));
      link.classList.add('active');

      const href = link.getAttribute('href');
      state.currentView = href.replace('#', '');
      renderCurrentView();
    });
  });

  document.getElementById('logout-button').onclick = handleLogout;
  document.getElementById('settings-shortcut-btn').onclick = () => {
    navLinks.forEach(l => l.classList.remove('active'));
    document.getElementById('nav-teams').classList.add('active');
    state.currentView = 'teams';
    renderCurrentView();
  };
}

function renderCurrentView() {
  const viewRenderer = views[state.currentView];
  if (viewRenderer) {
    viewRenderer();
  } else {
    document.getElementById('main-content-view').innerHTML = `
      <div class="view-header">
        <div class="view-title-group">
          <h2>Page Under Construction</h2>
          <p>The requested view: ${state.currentView} will be available soon.</p>
        </div>
      </div>
    `;
  }
}

// ==========================================
// 1. BI DASHBOARD CONTROLLER
// ==========================================
views.dashboard = async () => {
  const main = document.getElementById('main-content-view');
  main.innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h2>Executive BI Dashboard</h2>
        <p>Dynamic platform utilization metrics and billing consumption forecasts.</p>
      </div>
      <div class="action-row">
        <button class="btn-secondary" id="sim-usage-btn">⚡ Simulate Usage Event</button>
        <button class="btn-secondary" id="toggle-theme-btn">🌓 Toggle Color Theme</button>
      </div>
    </div>

    <!-- METRICS GRID -->
    <div class="metrics-grid">
      <div class="stats-card">
        <div class="card-title">Total API Requests</div>
        <div class="card-value" id="dash-api-calls">...</div>
        <div class="card-change up" id="dash-api-forecast">Forecast: ...</div>
      </div>
      <div class="stats-card">
        <div class="card-title">Storage Utilization</div>
        <div class="card-value" id="dash-storage-gb">... GB</div>
        <div class="card-change up" id="dash-storage-pct">Limit: ...</div>
      </div>
      <div class="stats-card">
        <div class="card-title">Active Team Members</div>
        <div class="card-value" id="dash-users-count">...</div>
        <div class="card-change" id="dash-users-limit">Limit: ...</div>
      </div>
    </div>

    <!-- ANALYTICS PLOTS -->
    <div class="analytics-grid">
      <div class="chart-card">
        <div class="chart-header">
          <h3>Workspace Usage Trajectory</h3>
          <span style="color:var(--gold-primary);">Real-time SVG Renderer</span>
        </div>
        <div class="chart-area" id="svg-chart-wrapper">
          <!-- Render dynamic SVG graph -->
        </div>
      </div>
      <div class="chart-card">
        <div class="chart-header">
          <h3>AI Business Intelligence</h3>
        </div>
        <div style="display:flex; flex-direction:column; gap:16px;">
          <div class="stats-card" style="padding:16px; background-color: var(--bg-hover);">
            <div class="card-title" style="font-size:0.75rem;">Account Churn Likelihood</div>
            <div class="card-value" id="ai-churn-percentage" style="font-size:1.75rem; margin:6px 0;">...%</div>
            <span class="status-indicator" id="ai-churn-badge" style="align-self:flex-start;">...</span>
          </div>
          <div style="font-size:0.85rem; color:var(--text-muted); line-height:1.4;">
            <strong>AI Forecast Recommendation:</strong>
            <p id="ai-forecast-rec" style="margin-top:4px;">Analyzing records...</p>
          </div>
        </div>
      </div>
    </div>
  `;

  // Hook interactive features
  document.getElementById('toggle-theme-btn').onclick = () => {
    document.body.classList.toggle('dark-theme');
    showToast('App layout theme toggled.', 'success');
  };

  document.getElementById('sim-usage-btn').onclick = async () => {
    if (!state.activeWorkspaceId) {
      showToast('Create a workspace to log usage statistics.', 'warning');
      return;
    }

    try {
      // Log random API requests (1000 to 5000) and Storage (0.1 to 0.5 GB)
      const apiCalls = Math.floor(1000 + Math.random() * 4000);
      const storageBytes = Math.floor((0.1 + Math.random() * 0.4) * 1024 * 1024 * 1024);

      await apiRequest('/api/usage/log', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: state.activeWorkspaceId,
          metricCode: 'API_CALLS',
          value: apiCalls
        })
      });

      await apiRequest('/api/usage/log', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: state.activeWorkspaceId,
          metricCode: 'STORAGE_BYTES',
          value: storageBytes
        })
      });

      showToast(`Simulated Usage: logged +${apiCalls} API calls, +${(storageBytes/(1024*1024*1024)).toFixed(2)} GB storage.`, 'success');
      views.dashboard(); // Refresh data
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  // Fetch Dashboard Stats
  try {
    const summary = await apiRequest('/api/usage/summary');
    const sub = await apiRequest('/api/subscription/active');
    const aiPredict = await apiRequest('/api/ai/forecast');

    const apiCallsVal = summary.aggregates.apiCalls;
    const storageGbVal = (summary.aggregates.storageBytes / (1024 * 1024 * 1024)).toFixed(2);
    const activeUsersVal = summary.aggregates.activeUsers;

    document.getElementById('dash-api-calls').innerText = apiCallsVal.toLocaleString();
    document.getElementById('dash-storage-gb').innerText = storageGbVal;
    document.getElementById('dash-users-count').innerText = activeUsersVal;

    // Plan Limits
    if (sub && sub.plan) {
      const apiLimit = sub.plan.limits.find(l => l.featureCode === 'LIMIT_API_CALLS')?.limitValue || 1000;
      const storageLimit = sub.plan.limits.find(l => l.featureCode === 'LIMIT_STORAGE_GB')?.limitValue || 1;
      const usersLimit = sub.plan.limits.find(l => l.featureCode === 'LIMIT_USERS')?.limitValue || 1;

      document.getElementById('dash-api-forecast').innerText = `Forecast: ${aiPredict.forecasting.nextMonthPrediction.toLocaleString()} next cycle`;
      document.getElementById('dash-storage-pct').innerText = `Limit: ${storageLimit} GB (${((storageGbVal / storageLimit) * 100).toFixed(0)}%)`;
      document.getElementById('dash-users-limit').innerText = `Limit: ${usersLimit} user seats`;
    }

    // AI Churn Prediction
    document.getElementById('ai-churn-percentage').innerText = `${aiPredict.churnAnalysis.riskPercentage}%`;
    const churnBadge = document.getElementById('ai-churn-badge');
    churnBadge.innerText = aiPredict.churnAnalysis.churnRisk + ' RISK';
    if (aiPredict.churnAnalysis.churnRisk === 'HIGH') churnBadge.className = 'status-indicator danger';
    else if (aiPredict.churnAnalysis.churnRisk === 'MEDIUM') churnBadge.className = 'status-indicator warning';
    else churnBadge.className = 'status-indicator success';

    document.getElementById('ai-forecast-rec').innerText = aiPredict.churnAnalysis.recommendation;

    // Render SVG Graph details
    renderSvgUsageGraph(summary.history);

  } catch (err) {
    showToast('Failed to compile dashboard reports.', 'danger');
  }
};

function renderSvgUsageGraph(history) {
  const chartWrapper = document.getElementById('svg-chart-wrapper');
  if (history.length < 2) {
    chartWrapper.innerHTML = `<div class="empty-state">Not enough usage records logged yet. Use the "Simulate Usage" button to populate graphs.</div>`;
    return;
  }

  // Filter API Call records
  const apiPoints = history
    .filter(h => h.metricCode === 'API_CALLS')
    .slice(-10)
    .reverse();

  if (apiPoints.length < 2) {
    chartWrapper.innerHTML = `<div class="empty-state">Gathering API logs...</div>`;
    return;
  }

  const width = 500;
  const height = 240;
  const padding = 30;

  const maxVal = Math.max(...apiPoints.map(p => p.value)) * 1.1 || 1000;
  
  // Create SVG points coordinates
  const coords = apiPoints.map((pt, i) => {
    const x = padding + (i / (apiPoints.length - 1)) * (width - padding * 2);
    const y = height - padding - (pt.value / maxVal) * (height - padding * 2);
    return { x, y, val: pt.value };
  });

  const pathD = `M ${coords.map(c => `${c.x} ${c.y}`).join(' L ')}`;

  let dotsMarkup = coords.map(c => `
    <circle cx="${c.x}" cy="${c.y}" r="5" class="svg-graph-dots" />
    <text x="${c.x}" y="${c.y - 8}" fill="var(--text-muted)" font-size="8" text-anchor="middle">${Math.round(c.val)}</text>
  `).join('');

  chartWrapper.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" class="svg-chart-container" style="width: 100%; height: 100%;">
      <!-- Grids -->
      <line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" stroke="var(--border-color)" stroke-width="1"/>
      <line x1="${padding}" y1="${padding}" x2="${padding}" y2="${height - padding}" stroke="var(--border-color)" stroke-width="1"/>
      
      <!-- Graph Line -->
      <path d="${pathD}" class="svg-graph-path" />
      
      <!-- Nodes & Labels -->
      ${dotsMarkup}
    </svg>
  `;
}

// ==========================================
// 2. WORKSPACES CONTROLLER
// ==========================================
views.workspaces = async () => {
  const main = document.getElementById('main-content-view');
  main.innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h2>Workspaces Isolation Directory</h2>
        <p>Isolated directories containing your teams and projects.</p>
      </div>
      <button class="btn-primary" id="create-workspace-btn" style="width:auto; padding:10px 20px;">+ Create Workspace</button>
    </div>

    <!-- WORKSPACE ADD MODAL -->
    <div id="workspace-modal" class="auth-wrapper hidden" style="position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.6); z-index:200;">
      <div class="auth-card" style="width:400px; padding:30px;">
        <h3 style="margin-bottom:16px; font-family:var(--font-display);">New Workspace Creation</h3>
        <form id="workspace-form">
          <div class="form-group">
            <label for="ws-name">Workspace Name</label>
            <input type="text" id="ws-name" class="input-field" required placeholder="API Engineering Gateway">
          </div>
          <div class="form-group">
            <label for="ws-desc">Description</label>
            <textarea id="ws-desc" class="input-field" style="resize:none; height:80px;" placeholder="Core development endpoints"></textarea>
          </div>
          <div style="display:flex; gap:10px; margin-top:20px;">
            <button type="submit" class="btn-primary" style="flex:1;">Build Workspace</button>
            <button type="button" id="close-ws-modal" class="btn-secondary" style="flex:1;">Cancel</button>
          </div>
        </form>
      </div>
    </div>

    <div class="table-card">
      <div class="table-header">
        <h3>Active Workspaces List</h3>
      </div>
      <div class="data-table-wrapper">
        <table class="data-table">
          <thead>
            <tr>
              <th>Workspace Name</th>
              <th>Description</th>
              <th>Created Date</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody id="workspaces-table-body">
            <!-- Populated dynamically -->
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Hooks
  const modal = document.getElementById('workspace-modal');
  document.getElementById('create-workspace-btn').onclick = () => modal.classList.remove('hidden');
  document.getElementById('close-ws-modal').onclick = () => modal.classList.add('hidden');

  document.getElementById('workspace-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById('ws-name').value;
    const description = document.getElementById('ws-desc').value;

    try {
      await apiRequest('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify({ name, description })
      });
      showToast('Workspace created successfully.', 'success');
      modal.classList.add('hidden');
      await loadWorkspaces(); // Refresh header list
      views.workspaces(); // Re-render view
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  // Load Workspaces list
  try {
    const list = await apiRequest('/api/workspaces');
    const tbody = document.getElementById('workspaces-table-body');
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-center" style="color:var(--text-muted)">No active workspaces created. Click the build button to create one.</td></tr>`;
      return;
    }
    tbody.innerHTML = list.map(w => `
      <tr>
        <td><strong>${w.name}</strong></td>
        <td>${w.description || 'No description provided.'}</td>
        <td>${new Date(w.createdAt).toLocaleDateString()}</td>
        <td><span class="status-indicator success">ACTIVE</span></td>
      </tr>
    `).join('');
  } catch (err) {
    showToast('Failed to load workspaces list.', 'danger');
  }
};

// ==========================================
// 3. TEAMS & ORGANIZATIONS CONTROLLER
// ==========================================
views.teams = async () => {
  const main = document.getElementById('main-content-view');
  main.innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h2>Teams & Organizations Control</h2>
        <p>Configure team members, organization directories, and white-label branding.</p>
      </div>
    </div>

    <div class="analytics-grid" style="grid-template-columns: 1fr 1fr; margin-bottom: 30px;">
      <!-- branding card -->
      <div class="chart-card" style="min-height: auto;">
        <div class="chart-header">
          <h3>White-Label Branding Settings</h3>
        </div>
        <form id="branding-form" style="display:flex; flex-direction:column; gap:16px;">
          <div class="form-group">
            <label for="brand-name">Portal Brand Name</label>
            <input type="text" id="brand-name" class="input-field">
          </div>
          <div class="form-group">
            <label for="brand-domain">Custom Domain Support</label>
            <input type="text" id="brand-domain" class="input-field" placeholder="portal.mycompany.com">
          </div>
          <div style="display:flex; gap:16px;">
            <div class="form-group" style="flex:1;">
              <label for="brand-primary">Primary Theme (Gold Hex)</label>
              <input type="color" id="brand-primary" class="input-field" style="height:44px; padding:4px;">
            </div>
            <div class="form-group" style="flex:1;">
              <label for="brand-secondary">Secondary Theme</label>
              <input type="color" id="brand-secondary" class="input-field" style="height:44px; padding:4px;">
            </div>
          </div>
          <button type="submit" class="btn-primary">Update Custom Theme branding</button>
        </form>
      </div>

      <!-- Invite Member -->
      <div class="chart-card" style="min-height: auto;">
        <div class="chart-header">
          <h3>Invite Team Members</h3>
        </div>
        <form id="invite-form" style="display:flex; flex-direction:column; gap:16px;">
          <div class="form-group">
            <label for="invite-email">Member Email</label>
            <input type="email" id="invite-email" class="input-field" required placeholder="colleague@company.com">
          </div>
          <div class="form-group">
            <label for="invite-role">Assign Role</label>
            <select id="invite-role" class="switcher-dropdown" style="width:100%; height:44px;">
              <!-- Populated dynamically -->
            </select>
          </div>
          <button type="submit" class="btn-primary">Send Organization Invitation</button>
        </form>
      </div>
    </div>

    <!-- Active Members directories -->
    <div class="table-card">
      <div class="table-header">
        <h3>Organization Members List</h3>
      </div>
      <div class="data-table-wrapper">
        <table class="data-table">
          <thead>
            <tr>
              <th>Member Email</th>
              <th>Active Scope Role</th>
              <th>Status</th>
              <th>Joined Date</th>
            </tr>
          </thead>
          <tbody id="members-table-body">
            <!-- Dynamically populated -->
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Load configuration details
  try {
    const branding = await apiRequest('/api/settings/branding');
    document.getElementById('brand-name').value = branding.name || '';
    document.getElementById('brand-domain').value = branding.customDomain || '';
    document.getElementById('brand-primary').value = branding.primaryColor || '#D4AF37';
    document.getElementById('brand-secondary').value = branding.secondaryColor || '#0F1115';

    // Populate role selections
    const roles = await apiRequest('/api/rbac/roles');
    document.getElementById('invite-role').innerHTML = roles
      .map(r => `<option value="${r.name}">${r.name}</option>`)
      .join('');

    // Load members
    const members = await apiRequest('/api/organization/members');
    document.getElementById('members-table-body').innerHTML = members.map(m => `
      <tr>
        <td><strong>${m.user.email}</strong></td>
        <td><span class="role-badge" style="margin-top:0;">${m.role.name}</span></td>
        <td><span class="status-indicator success">${m.user.status}</span></td>
        <td>${new Date(m.user.createdAt).toLocaleDateString()}</td>
      </tr>
    `).join('');

  } catch (err) {
    showToast('Failed to compile Organization details.', 'danger');
  }

  // Handle branding update form
  document.getElementById('branding-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById('brand-name').value;
    const customDomain = document.getElementById('brand-domain').value;
    const primaryColor = document.getElementById('brand-primary').value;
    const secondaryColor = document.getElementById('brand-secondary').value;

    try {
      await apiRequest('/api/organization/branding', {
        method: 'PUT',
        body: JSON.stringify({ name, customDomain, primaryColor, secondaryColor })
      });
      showToast('Theme branding updated successfully.', 'success');
      
      // Update local storage representation
      const updatedOrgs = state.organizations.map(o => {
        if (o.id === state.activeOrgId) {
          return {
            ...o,
            name,
            branding: { logoUrl: null, customDomain, primaryColor, secondaryColor }
          };
        }
        return o;
      });
      state.organizations = updatedOrgs;
      sessionStorage.setItem('organizations', JSON.stringify(updatedOrgs));
      setupThemeBranding();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  // Handle Invitation
  document.getElementById('invite-form').onsubmit = async (e) => {
    e.preventDefault();
    const email = document.getElementById('invite-email').value;
    const roleName = document.getElementById('invite-role').value;

    try {
      await apiRequest('/api/organization/invite', {
        method: 'POST',
        body: JSON.stringify({ email, roleName })
      });
      showToast(`Invitation successfully sent to ${email}`, 'success');
      document.getElementById('invite-email').value = '';
      views.teams(); // Refresh list
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };
};

// ==========================================
// 4. BILLING & SUBSCRIPTIONS CONTROLLER
// ==========================================
views.billing = async () => {
  const main = document.getElementById('main-content-view');
  main.innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h2>Billing & Subscription Lifecycle</h2>
        <p>Upgrade plans, apply coupon discounts, review invoices, or configure addon seats.</p>
      </div>
    </div>

    <!-- ACTIVE SUBSCRIPTION PROFILE -->
    <div class="stats-card" style="margin-bottom:30px; flex-direction:row; justify-content:space-between; align-items:center;">
      <div>
        <div class="card-title">Currently Subscribed Tier</div>
        <h2 style="font-family:var(--font-display); font-size:2rem; margin:8px 0;" id="active-sub-name">Loading...</h2>
        <p style="color:var(--text-muted)" id="active-sub-period">Cycle End Date: ...</p>
      </div>
      <div class="action-row">
        <button class="btn-primary" style="width:auto; padding:10px 20px;" id="addon-seats-btn">Add Seats/Storage</button>
        <button class="btn-secondary" id="pause-sub-btn">Pause subscription</button>
      </div>
    </div>

    <!-- PURCHASE ADDONS MODAL -->
    <div id="addon-modal" class="auth-wrapper hidden" style="position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.6); z-index:200;">
      <div class="auth-card" style="width:400px; padding:30px;">
        <h3 style="margin-bottom:16px; font-family:var(--font-display);">Purchase Metric Addon Pack</h3>
        <form id="addon-form">
          <div class="form-group">
            <label for="addon-type">Addon Type</label>
            <select id="addon-type" class="switcher-dropdown" style="width:100%; height:44px;">
              <option value="ADDON_USERS">Extra Users Seats (+$5/seat)</option>
              <option value="ADDON_STORAGE_10GB">Extra Storage Pack (10GB) (+$10/pack)</option>
            </select>
          </div>
          <div class="form-group">
            <label for="addon-qty">Quantity</label>
            <input type="number" id="addon-qty" class="input-field" min="1" value="1">
          </div>
          <div style="display:flex; gap:10px; margin-top:20px;">
            <button type="submit" class="btn-primary" style="flex:1;">Buy Addons</button>
            <button type="button" id="close-addon-modal" class="btn-secondary" style="flex:1;">Cancel</button>
          </div>
        </form>
      </div>
    </div>

    <!-- CHECKOUT MODAL WITH PRORATION PREVIEW -->
    <div id="checkout-modal" class="auth-wrapper hidden" style="position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.6); z-index:200;">
      <div class="auth-card" style="width:440px; padding:30px;">
        <h3 style="margin-bottom:16px; font-family:var(--font-display); text-align:center;">Subscription Checkout</h3>
        <div style="background:var(--bg-hover); padding:16px; border-radius:var(--border-radius-md); margin-bottom:20px; font-size:0.85rem;">
          <div class="flex-between" style="margin-bottom:8px;">
            <span>Target Upgrade:</span>
            <strong id="chk-plan-name">Growth Plan</strong>
          </div>
          <div class="flex-between" style="margin-bottom:8px;">
            <span>Base price:</span>
            <span id="chk-plan-price">$49.00</span>
          </div>
          <div class="flex-between" style="margin-bottom:8px; color:var(--success)">
            <span>Unused Trial/Prorated Credit:</span>
            <span id="chk-prorated-credit">-$0.00</span>
          </div>
          <div class="flex-between" style="margin-bottom:8px; color:var(--success)">
            <span>Discount Applied:</span>
            <span id="chk-coupon-discount">-$0.00</span>
          </div>
          <hr style="border:0; border-top:1px solid var(--border-color); margin:12px 0;">
          <div class="flex-between" style="font-weight:700; font-size:1rem;">
            <span>Due Today (Prorated):</span>
            <span id="chk-final-total" class="gold-gradient-text">$49.00</span>
          </div>
        </div>

        <form id="checkout-form">
          <div class="form-group">
            <label for="coupon-input">Promo Code / Coupon</label>
            <div style="display:flex; gap:8px;">
              <input type="text" id="coupon-input" class="input-field" placeholder="WELCOME10">
              <button type="button" id="apply-coupon-btn" class="btn-secondary" style="border-radius:var(--border-radius-md)">Apply</button>
            </div>
          </div>
          <div class="form-group">
            <label>Mock Credit Card Number</label>
            <input type="text" class="input-field" value="4242 4242 4242 4242" placeholder="Card Number" required>
          </div>
          <div style="display:flex; gap:10px; margin-top:20px;">
            <button type="submit" class="btn-primary" style="flex:1;">Submit Payment</button>
            <button type="button" id="close-checkout-modal" class="btn-secondary" style="flex:1;">Cancel</button>
          </div>
        </form>
      </div>
    </div>

    <!-- COMPARISON PLANS GRID -->
    <h3 style="margin-bottom:16px; font-family:var(--font-display);">Subscription Plans Directory</h3>
    <div class="plans-grid" id="plans-comparison-grid">
      <!-- Dynamically filled -->
    </div>

    <!-- INVOICES HISTORY -->
    <div class="table-card" style="margin-top:40px;">
      <div class="table-header">
        <h3>Invoice History</h3>
      </div>
      <div class="data-table-wrapper">
        <table class="data-table">
          <thead>
            <tr>
              <th>Invoice ID</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Due Date</th>
              <th>Receipt</th>
            </tr>
          </thead>
          <tbody id="invoices-table-body">
            <!-- Dynamically filled -->
          </tbody>
        </table>
      </div>
    </div>

    <!-- VIEW RECEIPT MODAL -->
    <div id="receipt-modal" class="auth-wrapper hidden" style="position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.6); z-index:200; overflow-y:auto; padding:40px 0;">
      <div class="auth-card" style="max-width:700px; width:90%; padding:40px; background:white; color:#111;">
        <div id="receipt-modal-content">
          <!-- Dynamically filled -->
        </div>
        <div style="display:flex; gap:12px; margin-top:24px;">
          <button class="btn-primary" style="flex:1;" id="print-receipt-btn">Print / PDF Download</button>
          <button class="btn-secondary" style="flex:1; border-color:#ccc; color:#111;" id="close-receipt-modal">Close</button>
        </div>
      </div>
    </div>
  `;

  // Modal toggling setups
  const addonModal = document.getElementById('addon-modal');
  const checkoutModal = document.getElementById('checkout-modal');
  const receiptModal = document.getElementById('receipt-modal');

  document.getElementById('addon-seats-btn').onclick = () => addonModal.classList.remove('hidden');
  document.getElementById('close-addon-modal').onclick = () => addonModal.classList.add('hidden');
  document.getElementById('close-checkout-modal').onclick = () => checkoutModal.classList.add('hidden');
  document.getElementById('close-receipt-modal').onclick = () => receiptModal.classList.add('hidden');

  let activeCheckoutPlan = null;
  let couponDiscountValue = 0;
  let couponDiscountType = 'PERCENT';

  // Buy Addons
  document.getElementById('addon-form').onsubmit = async (e) => {
    e.preventDefault();
    const addonCode = document.getElementById('addon-type').value;
    const quantity = document.getElementById('addon-qty').value;

    try {
      await apiRequest('/api/subscription/addons', {
        method: 'POST',
        body: JSON.stringify({ addonCode, quantity })
      });
      showToast('Addon pack successfully purchased.', 'success');
      addonModal.classList.add('hidden');
      views.billing(); // Refresh
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  // Toggle Coupon validation
  document.getElementById('apply-coupon-btn').onclick = async () => {
    const code = document.getElementById('coupon-input').value;
    if (!code) return;
    try {
      const coupon = await apiRequest('/api/billing/coupon/validate', {
        method: 'POST',
        body: JSON.stringify({ code })
      });
      couponDiscountValue = coupon.discountValue;
      couponDiscountType = coupon.discountType;
      showToast(`Promo Applied: $${coupon.discountValue}${coupon.discountType === 'PERCENT' ? '%' : ''} off.`, 'success');
      recalculateCheckoutTotal();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  function recalculateCheckoutTotal() {
    if (!activeCheckoutPlan) return;
    const base = activeCheckoutPlan.basePrice;
    
    // Simulate active trial credit logic
    const credit = base > 0 ? 10.00 : 0.00; // Mock standard prorated trial credits
    let discount = 0;
    if (couponDiscountType === 'PERCENT') {
      discount = (base * couponDiscountValue) / 100;
    } else {
      discount = couponDiscountValue;
    }

    const dueToday = Math.max(0, base - credit - discount);

    document.getElementById('chk-prorated-credit').innerText = `-$${credit.toFixed(2)}`;
    document.getElementById('chk-coupon-discount').innerText = `-$${discount.toFixed(2)}`;
    document.getElementById('chk-final-total').innerText = `$${dueToday.toFixed(2)}`;
  }

  // Submit checkout payment
  document.getElementById('checkout-form').onsubmit = async (e) => {
    e.preventDefault();
    const code = document.getElementById('coupon-input').value;

    try {
      const response = await apiRequest('/api/subscription/change', {
        method: 'POST',
        body: JSON.stringify({
          targetPlanId: activeCheckoutPlan.id,
          couponCode: code
        })
      });
      showToast(response.message, 'success');
      checkoutModal.classList.add('hidden');
      views.billing();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  // Loading billing stats & plans
  try {
    const activeSub = await apiRequest('/api/subscription/active');
    const plans = await apiRequest('/api/plans');
    const invoices = await apiRequest('/api/billing/invoices');

    // Populate active sub card
    const nameEl = document.getElementById('active-sub-name');
    const periodEl = document.getElementById('active-sub-period');
    const pauseBtn = document.getElementById('pause-sub-btn');

    if (activeSub) {
      nameEl.innerText = `${activeSub.plan.name} (${activeSub.status})`;
      periodEl.innerText = `Cycle End Date: ${new Date(activeSub.currentPeriodEnd).toLocaleDateString()}`;
      pauseBtn.innerText = activeSub.status === 'PAUSED' ? 'Resume subscription' : 'Pause subscription';

      pauseBtn.onclick = async () => {
        try {
          const res = await apiRequest('/api/subscription/pause', { method: 'POST' });
          showToast(res.message, 'success');
          views.billing();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      };
    } else {
      nameEl.innerText = 'No Active Subscription';
    }

    // Populate plans comparative grid
    document.getElementById('plans-comparison-grid').innerHTML = plans.map(p => {
      const isCurrent = activeSub && activeSub.plan.id === p.id;
      const limitsList = p.limits.map(l => {
        let text = l.featureCode.replace('LIMIT_', '').replace('_', ' ');
        if (l.featureCode === 'ALLOW_WHITE_LABEL') {
          text = l.limitValue === 1 ? 'Branding white-label' : 'Default themes only';
        } else {
          text = `${l.limitValue} ${text}`;
        }
        return `<li class="plan-limit-item"><span class="plan-limit-icon">✓</span> ${text}</li>`;
      }).join('');

      return `
        <div class="plan-tier-card ${p.basePrice > 40 ? 'featured' : ''}">
          ${isCurrent ? '<span class="plan-badge">Active Plan</span>' : ''}
          <div class="plan-header">
            <h3>${p.name}</h3>
            <p>${p.description || 'Enterprise package limits'}</p>
          </div>
          <div class="plan-price-box">
            <span class="plan-price">$${p.basePrice}</span>
            <span class="plan-cycle">/ ${p.billingCycle.toLowerCase()}</span>
          </div>
          <ul class="plan-limits-list">
            ${limitsList}
          </ul>
          ${
            isCurrent 
              ? '<button class="btn-secondary" style="width:100%;" disabled>Active plan</button>' 
              : `<button class="btn-primary select-plan-btn" data-id="${p.id}" style="width:100%;">Select Tier</button>`
          }
        </div>
      `;
    }).join('');

    // Select plan actions
    document.querySelectorAll('.select-plan-btn').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-id');
        activeCheckoutPlan = plans.find(p => p.id === id);
        couponDiscountValue = 0;
        document.getElementById('chk-plan-name').innerText = activeCheckoutPlan.name;
        document.getElementById('chk-plan-price').innerText = `$${activeCheckoutPlan.basePrice.toFixed(2)}`;
        recalculateCheckoutTotal();
        checkoutModal.classList.remove('hidden');
      };
    });

    // Populate invoices list
    document.getElementById('invoices-table-body').innerHTML = invoices.map(inv => `
      <tr>
        <td><strong>${inv.invoiceNumber}</strong></td>
        <td>$${inv.total.toFixed(2)} ${inv.currency}</td>
        <td><span class="status-indicator ${inv.status === 'PAID' ? 'success' : 'danger'}">${inv.status}</span></td>
        <td>${new Date(inv.createdAt).toLocaleDateString()}</td>
        <td>
          <button class="btn-secondary view-receipt-btn" data-id="${inv.id}" style="padding:6px 12px; font-size:0.8rem;">View receipt</button>
        </td>
      </tr>
    `).join('');

    // Setup receipt viewing
    document.querySelectorAll('.view-receipt-btn').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-id');
        const inv = invoices.find(i => i.id === id);
        if (!inv) return;

        const subtotal = inv.subtotal || 0;
        const tax = inv.taxAmount || 0;
        const discount = inv.discountAmount || 0;
        const total = inv.total || 0;

        document.getElementById('receipt-modal-content').innerHTML = `
          <div class="invoice-bill-container">
            <div style="display:flex; justify-content:space-between; margin-bottom:30px;">
              <div>
                <h1 style="font-size:24px; margin-bottom:4px;">TAX RECEIPT</h1>
                <p style="color:#666;">Reference ID: ${inv.invoiceNumber}</p>
                <p style="color:#666;">Date: ${new Date(inv.createdAt).toLocaleDateString()}</p>
              </div>
              <div style="text-align:right;">
                <h2 style="color:var(--gold-primary); font-size:22px; font-weight:700;">Global Enterprise</h2>
                <p style="color:#666;">global.saasportal.com</p>
              </div>
            </div>

            <hr style="border:0; border-top:1px solid #eee; margin:20px 0;">

            <div style="margin-bottom:30px;">
              <h4 style="margin-bottom:8px;">Billed To:</h4>
              <p>Organization ID: <strong>${inv.organizationId}</strong></p>
            </div>

            <table style="width:100%; border-collapse:collapse; text-align:left; margin-bottom:30px;">
              <thead>
                <tr style="border-bottom:2px solid #333;">
                  <th style="padding:10px 0;">Description</th>
                  <th style="text-align:right; padding:10px 0;">Price</th>
                </tr>
              </thead>
              <tbody>
                <tr style="border-bottom:1px solid #eee;">
                  <td style="padding:12px 0;">SaaS Subscription Base Upgrade</td>
                  <td style="text-align:right; padding:12px 0;">$${subtotal.toFixed(2)}</td>
                </tr>
                <tr style="border-bottom:1px solid #eee;">
                  <td style="padding:12px 0;">Dynamic Promotional Discount</td>
                  <td style="text-align:right; padding:12px 0; color:green;">-$${discount.toFixed(2)}</td>
                </tr>
                <tr style="border-bottom:1px solid #eee;">
                  <td style="padding:12px 0;">Sales Taxes (18.0%)</td>
                  <td style="text-align:right; padding:12px 0;">$${tax.toFixed(2)}</td>
                </tr>
                <tr style="font-weight:700; font-size:16px;">
                  <td style="padding:16px 0;">Total Amount Paid</td>
                  <td style="text-align:right; padding:16px 0;">$${total.toFixed(2)} USD</td>
                </tr>
              </tbody>
            </table>

            <div style="text-align:center; font-size:12px; color:#999; margin-top:40px;">
              <p>Verified Payment Transaction via Secureship Network.</p>
              <p>Thank you for subscribing to Enterprise SaaS.</p>
            </div>
          </div>
        `;

        document.getElementById('print-receipt-btn').onclick = () => {
          window.print();
        };

        receiptModal.classList.remove('hidden');
      };
    });

  } catch (err) {
    showToast('Failed to compile billing history summaries.', 'danger');
  }
};

// ==========================================
// 5. DYNAMIC RBAC DESIGNER CONTROLLER
// ==========================================
views.rbac = async () => {
  const main = document.getElementById('main-content-view');
  main.innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h2>Custom Role-Based Access Control Designer</h2>
        <p>Formulate customized roles, define workspace permissions, and configure active user role limits.</p>
      </div>
    </div>

    <div class="analytics-grid" style="grid-template-columns: 2fr 1fr; gap:24px;">
      <!-- custom role designer -->
      <div class="chart-card">
        <div class="chart-header">
          <h3>Create Custom Scope Role</h3>
        </div>
        <form id="role-designer-form" style="display:flex; flex-direction:column; gap:16px;">
          <div class="form-group">
            <label for="new-role-name">Custom Role Name</label>
            <input type="text" id="new-role-name" class="input-field" placeholder="QA Lead Engineer" required>
          </div>
          <div class="form-group">
            <label for="new-role-desc">Role Description</label>
            <input type="text" id="new-role-desc" class="input-field" placeholder="Quality verification workspace access">
          </div>
          <div class="form-group">
            <label for="new-role-inherit">Inherit Permissions From Role</label>
            <select id="new-role-inherit" class="switcher-dropdown" style="width:100%; height:40px;">
              <option value="">Do not inherit (None)</option>
              <!-- Populated dynamically -->
            </select>
          </div>

          <label style="font-weight:600; color:var(--text-muted);">Assign Modules Permissions Scopes</label>
          <div style="display:grid; grid-template-columns: repeat(2, 1fr); gap:12px; max-height: 200px; overflow-y:auto; padding:8px; background:var(--bg-hover); border-radius:var(--border-radius-md);" id="rbac-permissions-checkboxes">
            <!-- Dynamically populated -->
          </div>

          <button type="submit" class="btn-primary" style="margin-top:10px;">Save Custom Role Settings</button>
        </form>
      </div>

      <!-- Assign role to members -->
      <div class="chart-card">
        <div class="chart-header">
          <h3>Assign Role Expirations</h3>
        </div>
        <form id="rbac-assign-form" style="display:flex; flex-direction:column; gap:16px;">
          <div class="form-group">
            <label for="assign-email">Member User Email</label>
            <input type="email" id="assign-email" class="input-field" required placeholder="member@company.com">
          </div>
          <div class="form-group">
            <label for="assign-role-id">Target Role</label>
            <select id="assign-role-id" class="switcher-dropdown" style="width:100%; height:40px;">
              <!-- Populated dynamically -->
            </select>
          </div>
          <div class="form-group">
            <label for="assign-expiry">Temporary Role Lifetime (Days)</label>
            <input type="number" id="assign-expiry" class="input-field" placeholder="Leave empty for permanent allocation" min="1">
          </div>
          <button type="submit" class="btn-primary">Apply Role Mapping</button>
        </form>
      </div>
    </div>

    <!-- Active Roles list -->
    <div class="table-card" style="margin-top:30px;">
      <div class="table-header">
        <h3>Dynamic Custom Roles Settings</h3>
      </div>
      <div class="data-table-wrapper">
        <table class="data-table">
          <thead>
            <tr>
              <th>Role Profile</th>
              <th>Description</th>
              <th>Inherited Parent</th>
              <th>System Role</th>
              <th>Options</th>
            </tr>
          </thead>
          <tbody id="roles-table-body">
            <!-- Dynamically filled -->
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Fetch Permissions & Roles Data
  try {
    const permissions = await apiRequest('/api/rbac/permissions');
    const roles = await apiRequest('/api/rbac/roles');

    // Populate Inherit selection dropdown
    document.getElementById('new-role-inherit').innerHTML += roles
      .map(r => `<option value="${r.id}">${r.name}</option>`)
      .join('');

    // Populate checkboxes for permissions
    document.getElementById('rbac-permissions-checkboxes').innerHTML = permissions.map(p => `
      <label style="display:flex; align-items:center; gap:8px; font-size:0.85rem; cursor:pointer;">
        <input type="checkbox" name="permissions-checks" value="${p.code}" style="cursor:pointer; width:16px; height:16px;">
        ${p.name} (${p.moduleCategory})
      </label>
    `).join('');

    // Populate assign role list select options
    document.getElementById('assign-role-id').innerHTML = roles
      .map(r => `<option value="${r.id}">${r.name}</option>`)
      .join('');

    // Populate roles table
    const tableBody = document.getElementById('roles-table-body');
    tableBody.innerHTML = roles.map(r => `
      <tr>
        <td><strong>${r.name}</strong></td>
        <td>${r.description || 'No description provided.'}</td>
        <td>${r.inheritedRole ? r.inheritedRole.name : '<span style="color:var(--text-muted)">None</span>'}</td>
        <td><span class="status-indicator ${r.isSystem ? 'info' : 'warning'}">${r.isSystem ? 'SYSTEM' : 'CUSTOM'}</span></td>
        <td>
          ${
            !r.isSystem 
              ? `<button class="btn-secondary delete-role-btn" data-id="${r.id}" style="padding:6px 12px; font-size:0.8rem; border-color:var(--danger); color:var(--danger)">Delete</button>`
              : `<span style="color:var(--text-muted); font-size:0.8rem;">ReadOnly</span>`
          }
        </td>
      </tr>
    `).join('');

    // Wire delete buttons
    document.querySelectorAll('.delete-role-btn').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-id');
        try {
          await apiRequest(`/api/rbac/roles/${id}`, { method: 'DELETE' });
          showToast('Role deleted successfully.', 'success');
          views.rbac();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      };
    });

  } catch (err) {
    showToast('Failed to compile RBAC details.', 'danger');
  }

  // Create Role Form handler
  document.getElementById('role-designer-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById('new-role-name').value;
    const description = document.getElementById('new-role-desc').value;
    const inheritedRoleId = document.getElementById('new-role-inherit').value || null;

    // Collect checked permissions
    const checked = [];
    document.querySelectorAll('input[name="permissions-checks"]:checked').forEach(chk => {
      checked.push(chk.value);
    });

    try {
      await apiRequest('/api/rbac/roles', {
        method: 'POST',
        body: JSON.stringify({ name, description, inheritedRoleId, permissionCodes: checked })
      });
      showToast('Custom Role added to organization database.', 'success');
      views.rbac();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  // Assign user role mapping
  document.getElementById('rbac-assign-form').onsubmit = async (e) => {
    e.preventDefault();
    const userEmail = document.getElementById('assign-email').value;
    const roleId = document.getElementById('assign-role-id').value;
    const expiresDays = document.getElementById('assign-expiry').value;

    try {
      await apiRequest('/api/rbac/users/assign', {
        method: 'POST',
        body: JSON.stringify({ userEmail, roleId, expiresDays })
      });
      showToast('Role mapping saved successfully.', 'success');
      document.getElementById('assign-email').value = '';
      document.getElementById('assign-expiry').value = '';
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };
};

// ==========================================
// 6. API KEYS CONTROLLER
// ==========================================
views.apikeys = async () => {
  const main = document.getElementById('main-content-view');
  main.innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h2>Developer Webhook & API Key Gateways</h2>
        <p>Configure access key tokens for background system automated script requests.</p>
      </div>
    </div>

    <div class="analytics-grid" style="grid-template-columns: 1fr 1.5fr;">
      <div class="chart-card" style="min-height: auto;">
        <div class="chart-header">
          <h3>Create API Token</h3>
        </div>
        <form id="apikey-form" style="display:flex; flex-direction:column; gap:16px;">
          <div class="form-group">
            <label for="key-name">API Token Reference Name</label>
            <input type="text" id="key-name" class="input-field" placeholder="Jenkins CI Integration" required>
          </div>
          <div class="form-group">
            <label for="key-scopes">Access Scopes</label>
            <select id="key-scopes" class="switcher-dropdown" style="width:100%; height:44px;">
              <option value="read">Read Only (usage:view, billing:view)</option>
              <option value="write">Write/Modify (usage:log)</option>
              <option value="admin">Full Admin Access (*)</option>
            </select>
          </div>
          <button type="submit" class="btn-primary">Generate Hashed Access Token</button>
        </form>
      </div>

      <div class="chart-card" style="min-height: auto; justify-content:center;" id="token-display-box">
        <div style="text-align:center; padding:20px; border: 2px dashed var(--border-color); border-radius: var(--border-radius-md);">
          <p style="color:var(--text-muted);">Generated tokens will be shown here. Keep them secure.</p>
        </div>
      </div>
    </div>

    <!-- Active keys table -->
    <div class="table-card" style="margin-top:30px;">
      <div class="table-header">
        <h3>Active API Credentials</h3>
      </div>
      <div class="data-table-wrapper">
        <table class="data-table">
          <thead>
            <tr>
              <th>Credential Name</th>
              <th>Prefix</th>
              <th>Scopes</th>
              <th>Status</th>
              <th>Generated Date</th>
              <th>Revoke</th>
            </tr>
          </thead>
          <tbody id="apikeys-table-body">
            <!-- Dynamically populated -->
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Create API Key Form handler
  document.getElementById('apikey-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById('key-name').value;
    const permissions = document.getElementById('key-scopes').value;

    try {
      const data = await apiRequest('/api/settings/apikeys', {
        method: 'POST',
        body: JSON.stringify({ name, permissions })
      });

      showToast('API Key generated successfully.', 'success');
      document.getElementById('key-name').value = '';

      // Display raw key
      document.getElementById('token-display-box').innerHTML = `
        <div style="background-color: var(--gold-glow); padding:20px; border: 1px solid var(--gold-primary); border-radius: var(--border-radius-md);">
          <h4 style="margin-bottom:8px;">Copy key token safely:</h4>
          <code style="font-family:monospace; font-size:1.1rem; word-break:break-all; background:var(--bg-dark); padding:8px 12px; display:block; border-radius:var(--border-radius-sm); border:1px solid var(--border-color); margin-bottom:12px;">${data.rawKey}</code>
          <p style="font-size:0.8rem; color:var(--danger)">WARNING: This secret token is only displayed once. Ensure you save it.</p>
        </div>
      `;

      views.apikeys(); // Refresh key table list
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  // Load API Keys list
  try {
    const list = await apiRequest('/api/settings/apikeys');
    document.getElementById('apikeys-table-body').innerHTML = list.map(k => `
      <tr>
        <td><strong>${k.name}</strong></td>
        <td><code>${k.keyPrefix}...</code></td>
        <td><span class="role-badge" style="margin-top:0;">${k.permissions}</span></td>
        <td><span class="status-indicator success">${k.status}</span></td>
        <td>${new Date(k.createdAt).toLocaleDateString()}</td>
        <td>
          <button class="btn-secondary revoke-key-btn" data-id="${k.id}" style="padding:6px 12px; font-size:0.8rem; border-color:var(--danger); color:var(--danger)">Revoke</button>
        </td>
      </tr>
    `).join('');

    document.querySelectorAll('.revoke-key-btn').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-id');
        try {
          await apiRequest(`/api/settings/apikeys/${id}`, { method: 'DELETE' });
          showToast('API Key revoked successfully.', 'success');
          views.apikeys();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      };
    });

  } catch (err) {
    showToast('Failed to load API keys list.', 'danger');
  }
};

// ==========================================
// 7. SECURITY AUDIT TIMELINE CONTROLLER
// ==========================================
views.audit = async () => {
  const main = document.getElementById('main-content-view');
  main.innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h2>Security & Auth Audit Trail</h2>
        <p>Chronological record of authentication accesses, billing operations, and role modifications.</p>
      </div>
    </div>

    <!-- Active logins sessions -->
    <div class="analytics-grid" style="grid-template-columns: 1fr 1fr; margin-bottom:30px;">
      <!-- Active session lists -->
      <div class="chart-card">
        <div class="chart-header">
          <h3>Active Device Logins</h3>
        </div>
        <div style="display:flex; flex-direction:column; gap:12px; max-height:240px; overflow-y:auto;" id="active-sessions-list">
          <!-- Dynamically filled -->
        </div>
      </div>

      <!-- Account Security Settings (MFA Configuration) -->
      <div class="chart-card" style="justify-content:space-between;">
        <div class="chart-header">
          <h3>MFA & GDPR Access Control</h3>
        </div>
        <div style="display:flex; flex-direction:column; gap:16px;">
          <div class="flex-between">
            <div>
              <strong>Multi-Factor Authentication (MFA)</strong>
              <p style="color:var(--text-muted); font-size:0.85rem;">Enforce 6-digit numeric token logins.</p>
            </div>
            <button class="btn-primary" style="width:auto; padding:8px 16px;" id="toggle-mfa-btn">Enforce MFA</button>
          </div>
          <hr style="border:0; border-top:1px solid var(--border-color)">
          <div class="flex-between">
            <div>
              <strong>GDPR Personal Data Extraction</strong>
              <p style="color:var(--text-muted); font-size:0.85rem;">Download account data catalog package.</p>
            </div>
            <button class="btn-secondary" id="export-gdpr-btn">Export Data File</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Full audit trail logs -->
    <div class="table-card">
      <div class="table-header">
        <h3>Audit Logs Timeline</h3>
        <div class="table-filters">
          <input type="text" id="audit-search-input" class="search-input" style="width:200px;" placeholder="Search metadata...">
          <button class="btn-secondary" id="audit-filter-btn">Apply Search</button>
        </div>
      </div>
      <div class="data-table-wrapper">
        <table class="data-table">
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Action Category</th>
              <th>IP Address</th>
              <th>Agent Client</th>
              <th>Details Metadata</th>
            </tr>
          </thead>
          <tbody id="audit-table-body">
            <!-- Dynamically populated -->
          </tbody>
        </table>
      </div>
    </div>
  `;

  // Hooks for security settings
  document.getElementById('toggle-mfa-btn').onclick = async () => {
    const enable = !state.user.mfaEnabled;
    try {
      const data = await apiRequest('/api/auth/mfa/toggle', {
        method: 'POST',
        body: JSON.stringify({ enable })
      });
      state.user.mfaEnabled = enable;
      sessionStorage.setItem('user', JSON.stringify(state.user));
      document.getElementById('mfa-status-badge').innerText = enable ? 'MFA: Enabled' : 'MFA: Disabled';
      
      if (enable) {
        showToast(`MFA configured successfully. Mock Secret key: ${data.secret}. Code: 123456`, 'success');
      } else {
        showToast('MFA protection disabled.', 'warning');
      }
      views.audit();
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  document.getElementById('export-gdpr-btn').onclick = async () => {
    try {
      const data = await apiRequest('/api/settings/gdpr/export', { method: 'POST' });
      // Create local file trigger download
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gdpr-data-export-${state.user.id}.json`;
      a.click();
      showToast('Account data pack exported successfully.', 'success');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  };

  // Search Audit logs filter
  document.getElementById('audit-filter-btn').onclick = () => {
    const search = document.getElementById('audit-search-input').value;
    loadAuditLogs(search);
  };

  async function loadAuditLogs(search = '') {
    try {
      const logs = await apiRequest(`/api/audit-logs?search=${search}`);
      document.getElementById('audit-table-body').innerHTML = logs.map(l => `
        <tr>
          <td><code>${new Date(l.createdAt).toLocaleString()}</code></td>
          <td><span class="role-badge" style="margin-top:0;">${l.eventType}</span></td>
          <td><code>${l.ipAddress || '127.0.0.1'}</code></td>
          <td><span style="font-size:0.8rem; color:var(--text-muted);">${l.device.substring(0, 30)}...</span></td>
          <td><code>${l.details}</code></td>
        </tr>
      `).join('');
    } catch (err) {
      showToast('Failed to load audit logs.', 'danger');
    }
  }

  // Load audit dashboard data
  try {
    const securityData = await apiRequest('/api/auth/security-dashboard');
    
    // Configure buttons state based on active configs
    document.getElementById('toggle-mfa-btn').innerText = state.user.mfaEnabled ? 'Disable MFA' : 'Enable MFA';

    // Populate active sessions list
    document.getElementById('active-sessions-list').innerHTML = securityData.sessions.map(s => `
      <div class="flex-between" style="padding:10px; border: 1px solid var(--border-color); border-radius: var(--border-radius-md); background:var(--bg-hover);">
        <div>
          <strong>${s.device.substring(0,25)}...</strong>
          <p style="font-size:0.75rem; color:var(--text-muted);">${s.ipAddress} - ${s.location || 'Unknown location'}</p>
        </div>
        ${
          s.token === state.token 
            ? '<span class="status-indicator success">Current</span>'
            : `<button class="btn-secondary revoke-sess-btn" data-id="${s.id}" style="padding:4px 8px; font-size:0.75rem; border-color:var(--danger); color:var(--danger)">Revoke</button>`
        }
      </div>
    `).join('');

    // Bind session revoking
    document.querySelectorAll('.revoke-sess-btn').forEach(btn => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-id');
        try {
          await apiRequest('/api/auth/sessions/revoke', {
            method: 'POST',
            body: JSON.stringify({ sessionId: id })
          });
          showToast('Device session revoked successfully.', 'success');
          views.audit();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      };
    });

    // Populate full audit logs list
    await loadAuditLogs();

  } catch (err) {
    showToast('Failed to fetch security logs metrics.', 'danger');
  }
};

// ==========================================
// 8. SUPER ADMIN CONTROL CONTROLLER
// ==========================================
views['super-admin'] = async () => {
  const main = document.getElementById('main-content-view');
  main.innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h2>Global Platform Administrator Panel</h2>
        <p>Monitor platform statistics, revenue metrics, database status logs, and active organizations.</p>
      </div>
    </div>

    <!-- Stats summary -->
    <div class="metrics-grid">
      <div class="stats-card">
        <div class="card-title">Registered Organizations</div>
        <div class="card-value" id="super-orgs-count">...</div>
      </div>
      <div class="stats-card">
        <div class="card-title">Platform Users</div>
        <div class="card-value" id="super-users-count">...</div>
      </div>
      <div class="stats-card">
        <div class="card-title">Gross Revenue Received</div>
        <div class="card-value" id="super-revenue-val">...</div>
      </div>
    </div>

    <!-- Health report panel -->
    <div class="analytics-grid" style="grid-template-columns: 1fr 2fr; gap:24px;">
      <!-- System status -->
      <div class="chart-card">
        <div class="chart-header">
          <h3>Health Monitor</h3>
        </div>
        <div style="display:flex; flex-direction:column; gap:16px;">
          <div class="flex-between">
            <span>Server Status:</span>
            <span class="status-indicator success" id="h-status">...</span>
          </div>
          <div class="flex-between">
            <span>Database Link:</span>
            <span class="status-indicator success" id="h-db">...</span>
          </div>
          <div class="flex-between">
            <span>System Uptime:</span>
            <code id="h-uptime">...</code>
          </div>
        </div>
      </div>

      <!-- Organizations Directory -->
      <div class="chart-card">
        <div class="chart-header">
          <h3>Active Organizations Registry</h3>
        </div>
        <div class="data-table-wrapper" style="max-height:220px; overflow-y:auto;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Organization</th>
                <th>Domain Prefix</th>
                <th>Subscription Status</th>
              </tr>
            </thead>
            <tbody id="super-orgs-table">
              <!-- Dynamically populated -->
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  // Fetch administrator dashboard stats
  try {
    const data = await apiRequest('/api/super-admin/dashboard');

    document.getElementById('super-orgs-count').innerText = data.stats.totalOrganizations;
    document.getElementById('super-users-count').innerText = data.stats.totalUsers;
    document.getElementById('super-revenue-val').innerText = `$${data.stats.totalRevenue.toFixed(2)}`;

    document.getElementById('h-status').innerText = data.health.status;
    document.getElementById('h-db').innerText = data.health.database;
    document.getElementById('h-uptime').innerText = `${Math.round(data.health.uptime)} seconds`;

    // Populate active org table list
    document.getElementById('super-orgs-table').innerHTML = data.organizationsList.map(o => `
      <tr>
        <td><strong>${o.name}</strong></td>
        <td><code>${o.customDomain || 'Unconfigured'}</code></td>
        <td>
          <span class="status-indicator info">${o.subscriptions[0]?.plan.name || 'No subscription'} (${o.subscriptions[0]?.status})</span>
        </td>
      </tr>
    `).join('');

  } catch (err) {
    showToast('Failed to fetch administrator statistics panel.', 'danger');
  }
};

// ==========================================
// 9. SYSTEM NOTIFICATIONS CONTROLLER
// ==========================================
async function loadNotifications() {
  if (!state.activeOrgId) return;
  try {
    const notifications = await apiRequest('/api/notifications');
    const unreadCount = notifications.filter(n => n.status === 'UNREAD').length;
    
    const countBadge = document.getElementById('notification-unread-count');
    if (unreadCount > 0) {
      countBadge.innerText = unreadCount;
      countBadge.classList.remove('hidden');
    } else {
      countBadge.classList.add('hidden');
    }

    // Populate dropdown list
    const container = document.getElementById('notifications-list-container');
    if (notifications.length === 0) {
      container.innerHTML = `<div class="empty-state">No new alerts.</div>`;
      return;
    }

    container.innerHTML = notifications.map(n => `
      <div class="notification-item ${n.status === 'UNREAD' ? 'unread' : ''}" data-id="${n.id}">
        <h4>${n.title}</h4>
        <p>${n.message}</p>
        <span class="notification-time">${new Date(n.sentAt).toLocaleTimeString()}</span>
      </div>
    `).join('');

    // Bind mark notification read action
    document.querySelectorAll('.notification-item').forEach(item => {
      item.onclick = async () => {
        const id = item.getAttribute('data-id');
        try {
          await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
          loadNotifications(); // Reload list
        } catch (err) {
          console.error(err);
        }
      };
    });

  } catch (err) {
    console.error(err);
  }
}

// Mark all read trigger
document.getElementById('mark-notifications-read-btn').onclick = async () => {
  try {
    const notifications = await apiRequest('/api/notifications');
    const unreads = notifications.filter(n => n.status === 'UNREAD');
    for (const n of unreads) {
      await apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' });
    }
    showToast('All notifications cleared.', 'success');
    loadNotifications();
  } catch (err) {
    console.error(err);
  }
};

// Bell Dropdown button toggle handler
document.getElementById('bell-dropdown-btn').onclick = (e) => {
  e.stopPropagation();
  document.getElementById('notifications-panel').classList.toggle('hidden');
};

document.addEventListener('click', () => {
  document.getElementById('notifications-panel').classList.add('hidden');
});

// ==========================================
// 10. AI ASSISTANT CHATBOT DRAWER
// ==========================================
function initAiAssistant() {
  const toggleBtn = document.getElementById('ai-toggle-btn');
  const chatDrawer = document.getElementById('ai-chat-drawer');
  const closeBtn = document.getElementById('ai-close-btn');
  const sendBtn = document.getElementById('ai-send-btn');
  const chatInput = document.getElementById('ai-chat-input');
  const chatMessages = document.getElementById('ai-chat-messages');

  toggleBtn.onclick = () => chatDrawer.classList.toggle('hidden');
  closeBtn.onclick = () => chatDrawer.classList.add('hidden');

  async function handleSendMessage() {
    const query = chatInput.value.trim();
    if (!query) return;

    // Append user message
    const userMsgEl = document.createElement('div');
    userMsgEl.className = 'user-msg';
    userMsgEl.innerText = query;
    chatMessages.appendChild(userMsgEl);
    chatInput.value = '';
    chatMessages.scrollTop = chatMessages.scrollHeight;

    // Append AI processing indicator
    const botLoadingEl = document.createElement('div');
    botLoadingEl.className = 'bot-msg';
    botLoadingEl.innerText = 'AI is compiling data metrics...';
    chatMessages.appendChild(botLoadingEl);
    chatMessages.scrollTop = chatMessages.scrollHeight;

    try {
      const data = await apiRequest('/api/ai/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ query })
      });
      
      const formatMarkdown = (text) => {
        return text
          .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
          .replace(/\*(.*?)\*/g, '<em>$1</em>')
          .replace(/`(.*?)`/g, '<code>$1</code>')
          .replace(/- (.*?)\n/g, '• $1<br>')
          .replace(/\n/g, '<br>');
      };

      botLoadingEl.innerHTML = formatMarkdown(data.reply);
    } catch (err) {
      botLoadingEl.innerText = 'Sorry, the prediction assistant encountered an error compiling records.';
    }
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  sendBtn.onclick = handleSendMessage;
  chatInput.onkeydown = (e) => {
    if (e.key === 'Enter') handleSendMessage();
  };
}

// ==========================================
// APP START BOOTSTRAPPER
// ==========================================
window.onload = async () => {
  initRouter();
  initAiAssistant();

  if (state.token && state.user) {
    document.getElementById('auth-container').classList.add('hidden');
    document.getElementById('app-container').classList.remove('hidden');
    await handleLoginSuccess();
  } else {
    document.getElementById('app-container').classList.add('hidden');
    document.getElementById('auth-container').classList.remove('hidden');
    initAuth();
  }
};
