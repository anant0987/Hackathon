(() => {
  let csrfToken = '';
  const message = document.getElementById('admin-message');

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showMessage(text, isError = false) {
    message.textContent = text;
    message.hidden = false;
    message.className = `rounded-xl border p-3 text-sm ${isError
      ? 'border-rose-200 bg-rose-50 text-rose-900'
      : 'border-blue-200 bg-blue-50 text-blue-900'}`;
  }

  async function api(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.method && options.method !== 'GET') headers.set('X-CSRF-Token', csrfToken);
    const response = await fetch(url, {
      ...options,
      headers,
      credentials: 'same-origin'
    });
    if (response.status === 401) {
      window.location.replace('login.html');
      throw new Error('Your session has expired. Please sign in again.');
    }
    let data = {};
    try {
      data = await response.json();
    } catch (error) {
      if (response.ok) throw new Error('The server returned an invalid response.');
    }
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }

  async function loadUsers() {
    const result = await api('/api/users');
    const body = document.getElementById('users-table');
    body.innerHTML = result.users.map((user) => `
      <tr>
        <td class="py-3 pr-3">
          <div class="font-semibold text-slate-900">${escapeHtml(user.display_name)}</div>
          <div class="text-xs text-slate-500">${escapeHtml(user.email)}</div>
        </td>
        <td class="py-3 pr-3">${escapeHtml(user.role)}</td>
        <td class="py-3 pr-3">${user.active ? 'Active' : 'Disabled'}</td>
        <td class="py-3">
          <form class="user-update-form flex flex-wrap items-center gap-2" data-user-id="${escapeHtml(user.id)}">
            <select name="role" class="rounded border border-slate-300 px-2 py-1">
              <option value="citizen" ${user.role === 'citizen' ? 'selected' : ''}>Citizen</option>
              <option value="employee" ${user.role === 'employee' ? 'selected' : ''}>Employee</option>
              <option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Admin</option>
            </select>
            <label class="flex items-center gap-1"><input name="active" type="checkbox" ${user.active ? 'checked' : ''}> Active</label>
            <button class="rounded bg-slate-800 px-2.5 py-1.5 font-semibold text-white hover:bg-slate-700">Save</button>
          </form>
        </td>
      </tr>
    `).join('');
    body.querySelectorAll('.user-update-form').forEach((form) => {
      form.addEventListener('submit', updateUser);
    });
  }

  async function updateUser(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await api(`/api/users/${encodeURIComponent(form.dataset.userId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: data.get('role'),
          active: data.get('active') === 'on'
        })
      });
      showMessage('Account updated.');
      await loadUsers();
    } catch (error) {
      showMessage(error.message, true);
    }
  }

  async function loadReports() {
    const result = await api('/api/reports');
    const container = document.getElementById('admin-reports');
    if (!result.reports.length) {
      container.innerHTML = '<p class="py-5 text-sm text-slate-500">No reports are available.</p>';
      return;
    }
    container.innerHTML = result.reports.map((report) => {
      const coordinates = Array.isArray(report.coordinates)
        ? `${report.coordinates[0]}, ${report.coordinates[1]}`
        : 'Unavailable';
      return `
        <article class="py-4">
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-mono text-xs font-bold text-slate-700">${escapeHtml(report.id)}</span>
            <span class="rounded bg-slate-100 px-2 py-0.5 text-xs">${escapeHtml(report.status)}</span>
            <span class="text-xs text-slate-500">${escapeHtml(report.reported_date)}</span>
          </div>
          <h3 class="mt-1 font-bold text-slate-900">${escapeHtml(report.title)}</h3>
          <p class="mt-1 text-sm text-slate-600">${escapeHtml(report.description)}</p>
          <div class="mt-2 grid gap-1 text-xs text-slate-600 sm:grid-cols-2">
            <span>Damage: ${escapeHtml(report.type)}</span>
            <span>District: ${escapeHtml(report.district)}</span>
            <span>Reporter: ${escapeHtml(report.citizen_name)}${report.reporter_email ? ` · ${escapeHtml(report.reporter_email)}` : ''}</span>
            <span>Coordinates: ${escapeHtml(coordinates)}</span>
            <span>Assigned: ${escapeHtml(report.assigned_to || 'Unassigned')}</span>
            <label class="flex items-center gap-2">Status:
              <select class="report-status-select rounded border border-slate-300 bg-white px-2 py-0.5 text-xs font-semibold" data-report-id="${escapeHtml(report.id)}">
                <option value="Active" ${report.status === 'Active' ? 'selected' : ''}>Active</option>
                <option value="Under Review" ${report.status === 'Under Review' ? 'selected' : ''}>Under Review</option>
                <option value="Resolved" ${report.status === 'Resolved' ? 'selected' : ''}>Resolved</option>
              </select>
            </label>
          </div>
          ${report.photo_url ? `<img src="${escapeHtml(report.photo_url)}" alt="Incident photo" loading="lazy" class="mt-3 max-h-56 rounded-lg border border-slate-200 object-cover">` : ''}
        </article>
      `;
    }).join('');
    container.querySelectorAll('.report-status-select').forEach((sel) => {
      sel.addEventListener('change', async (event) => {
        const select = event.currentTarget;
        try {
          await api(`/api/reports/${encodeURIComponent(select.dataset.reportId)}/status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: select.value })
          });
          showMessage(`Updated report ${select.dataset.reportId} to ${select.value}.`);
          await loadReports();
        } catch (error) {
          showMessage(error.message, true);
          await loadReports();
        }
      });
    });
  }

  async function loadAudit() {
    const result = await api('/api/audit-logs');
    document.getElementById('audit-table').innerHTML = result.logs.map((entry) => `
      <tr>
        <td class="py-2 pr-3 whitespace-nowrap">${escapeHtml(entry.timestamp)}</td>
        <td class="py-2 pr-3 font-mono">${escapeHtml(entry.user_id)}</td>
        <td class="py-2 pr-3">${escapeHtml(entry.role)}</td>
        <td class="py-2 pr-3 font-semibold">${escapeHtml(entry.action)}</td>
        <td class="py-2 font-mono">${escapeHtml(JSON.stringify(entry.details))}</td>
      </tr>
    `).join('');
  }

  document.getElementById('create-user-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    try {
      await api('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: fields.get('display_name'),
          email: fields.get('email'),
          password: fields.get('password'),
          role: fields.get('role')
        })
      });
      form.reset();
      showMessage('Account created. Share the initial password securely.');
      await loadUsers();
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  document.getElementById('refresh-users').addEventListener('click', () => loadUsers().catch(error => showMessage(error.message, true)));
  document.getElementById('refresh-audit').addEventListener('click', () => loadAudit().catch(error => showMessage(error.message, true)));
  document.getElementById('admin-logout').addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      window.location.replace('login.html');
    } catch (error) {
      showMessage(error.message, true);
    }
  });

  (async () => {
    try {
      const auth = await api('/api/auth/me');
      if (auth.user.role !== 'admin') {
        window.location.replace(auth.user.role === 'employee' ? 'warnings.html' : 'citizen.html');
        return;
      }
      csrfToken = auth.csrf_token;
      document.getElementById('admin-identity').textContent = `${auth.user.display_name} · Admin`;
      await Promise.all([loadUsers(), loadReports(), loadAudit()]);
    } catch (error) {
      showMessage(error.message, true);
    }
  })();
})();
