(function () {
  document.addEventListener('DOMContentLoaded', async () => {
    const select = document.getElementById('guild-switcher');
    if (!select) return;

    try {
      const res = await fetch('/api/my-guilds', { credentials: 'same-origin' });
      const { guilds, activeGuildId } = await res.json();

      if (!guilds || guilds.length < 2) return;

      select.innerHTML = guilds.map(g =>
        `<option value="${g.id}" ${g.id === activeGuildId ? 'selected' : ''}>${g.name}</option>`,
      ).join('');
      select.style.display = '';

      select.addEventListener('change', () => {
        const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content;
        fetch('/switch-guild', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
          body: JSON.stringify({ guildId: select.value }),
          credentials: 'same-origin',
        }).then(() => location.reload()).catch(err => console.error('[GuildSwitcher]', err));
      });
    } catch (err) {
      console.error('[GuildSwitcher]', err);
    }
  });
})();
