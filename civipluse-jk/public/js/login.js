(() => {
  const form = document.getElementById('demo-login-form');
  if (!form) return;

  const roleButtons = [...document.querySelectorAll('[data-login-role]')];
  const identifier = document.getElementById('login-identifier');
  const identifierLabel = document.getElementById('login-identifier-label');
  const password = document.getElementById('login-password');
  const passwordToggle = document.getElementById('toggle-password');
  const result = document.getElementById('login-result');
  const destination = document.getElementById('login-destination');

  function setRole(role) {
    identifier.value = '';
    password.value = '';
    password.type = 'password';
    passwordToggle.setAttribute('aria-pressed', 'false');
    passwordToggle.setAttribute('aria-label', 'Show password');
    passwordToggle.innerHTML = '<i data-lucide="eye" class="w-4 h-4"></i>';
    roleButtons.forEach((button) => {
      const active = button.dataset.loginRole === role;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });

    if (role === 'staff') {
      identifierLabel.textContent = 'Department email';
      identifier.placeholder = 'name@department.gov.in';
      destination.href = 'warnings.html';
      destination.innerHTML = 'Continue to Staff Console <i data-lucide="arrow-right" class="w-4 h-4"></i>';
    } else {
      identifierLabel.textContent = 'Email or phone';
      identifier.placeholder = 'name@example.com';
      destination.href = 'citizen.html';
      destination.innerHTML = 'Continue to Citizen Portal <i data-lucide="arrow-right" class="w-4 h-4"></i>';
    }

    result.hidden = true;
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

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    result.hidden = false;
    result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  if (window.lucide) window.lucide.createIcons();
})();
