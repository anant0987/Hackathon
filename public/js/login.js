(() => {
  const form = document.getElementById('demo-login-form');
  if (!form) return;

  const roleButtons = [...document.querySelectorAll('[data-login-role]')];
  const roleSelector = roleButtons[0]?.parentElement?.parentElement;
  const identifier = document.getElementById('login-identifier');
  const identifierLabel = document.getElementById('login-identifier-label');
  const password = document.getElementById('login-password');
  const passwordToggle = document.getElementById('toggle-password');
  const registerNameField = document.getElementById('register-name-field');
  const registerName = document.getElementById('register-name');
  const submitButton = document.getElementById('auth-submit');
  const errorMessage = document.getElementById('login-error');
  const modePrompt = document.getElementById('auth-mode-prompt');
  const modeToggle = document.getElementById('toggle-auth-mode');
  let selectedRole = 'citizen';
  let mode = 'login';

  function defaultDestination(role) {
    if (role === 'admin') return 'admin.html';
    if (role === 'employee') return 'warnings.html';
    return 'citizen.html';
  }

  function destinationFor(user) {
    const requested = new URLSearchParams(window.location.search).get('next') || '';
    const allowed = {
      citizen: ['citizen.html', 'map.html', 'potholes.html', 'landslide.html', 'architecture.html'],
      employee: ['citizen.html', 'map.html', 'potholes.html', 'landslide.html', 'architecture.html', 'warnings.html'],
      admin: ['citizen.html', 'map.html', 'potholes.html', 'landslide.html', 'architecture.html', 'warnings.html', 'admin.html']
    };
    return (allowed[user.role] || []).includes(requested) ? requested : defaultDestination(user.role);
  }

  function setRole(role) {
    selectedRole = role;
    roleButtons.forEach((button) => {
      const active = button.dataset.loginRole === role;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    if (role === 'staff') {
      identifierLabel.textContent = 'Department email';
      identifier.placeholder = 'name@department.gov.in';
    } else {
      identifierLabel.textContent = 'Email address';
      identifier.placeholder = 'name@example.com';
    }
  }

  function setMode(nextMode) {
    mode = nextMode;
    const registering = mode === 'register';
    roleSelector.hidden = registering;
    registerNameField.hidden = !registering;
    registerName.required = registering;
    password.autocomplete = registering ? 'new-password' : 'current-password';
    password.minLength = registering ? 12 : 1;
    document.getElementById('password-hint').textContent = registering
      ? 'At least 12 characters'
      : 'Use your account password';
    submitButton.innerHTML = registering
      ? 'Create account <i data-lucide="arrow-right" class="ml-1 inline-block h-4 w-4 align-[-3px]"></i>'
      : 'Sign in <i data-lucide="arrow-right" class="ml-1 inline-block h-4 w-4 align-[-3px]"></i>';
    modePrompt.textContent = registering ? 'Already have an account?' : 'New to CivicPulse?';
    modeToggle.textContent = registering ? 'Sign in instead' : 'Create a Citizen account';
    errorMessage.hidden = true;
    if (window.lucide) window.lucide.createIcons();
  }

  roleButtons.forEach((button) => {
    button.addEventListener('click', () => setRole(button.dataset.loginRole));
  });

  passwordToggle.addEventListener('click', () => {
    const reveal = password.type === 'password';
    password.type = reveal ? 'text' : 'password';
    passwordToggle.setAttribute('aria-pressed', String(reveal));
    passwordToggle.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
    passwordToggle.innerHTML = `<i data-lucide="${reveal ? 'eye-off' : 'eye'}" class="w-4 h-4"></i>`;
    if (window.lucide) window.lucide.createIcons();
  });

  modeToggle.addEventListener('click', () => setMode(mode === 'login' ? 'register' : 'login'));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errorMessage.hidden = true;
    if (!form.reportValidity()) return;

    const payload = {
      email: identifier.value.trim(),
      password: password.value
    };
    if (mode === 'register') payload.display_name = registerName.value.trim();

    submitButton.disabled = true;
    try {
      const response = await fetch(
        mode === 'register' ? '/api/auth/register' : '/api/auth/login',
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Authentication failed (${response.status}).`);
      window.location.replace(destinationFor(result.user));
    } catch (error) {
      errorMessage.textContent = error.message || 'Could not sign in. Please retry.';
      errorMessage.hidden = false;
    } finally {
      submitButton.disabled = false;
    }
  });

  fetch('/api/auth/me', { credentials: 'same-origin' })
    .then(async (response) => {
      if (response.status === 401) return;
      if (!response.ok) throw new Error('Could not verify the current session.');
      const result = await response.json();
      window.location.replace(destinationFor(result.user));
    })
    .catch((error) => {
      errorMessage.textContent = error.message;
      errorMessage.hidden = false;
    });

  setRole(selectedRole);
  setMode('login');
  if (window.lucide) window.lucide.createIcons();
})();
