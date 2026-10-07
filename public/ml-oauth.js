// Manejo de OAuth con Mercado Libre

async function startMLAuth() {
  try {
    const response = await fetch('/api/auth/start');
    const data = await response.json();
    if (data.authUrl) {
      // Abrir en ventana popup para que el usuario autorice
      const width = 500;
      const height = 600;
      const left = (window.innerWidth - width) / 2;
      const top = (window.innerHeight - height) / 2;

      window.mlAuthWindow = window.open(
        data.authUrl,
        'ML_Auth',
        `width=${width},height=${height},left=${left},top=${top}`
      );

      // Esperar el callback
      window.mlAuthPending = true;
    } else {
      alert('Error: ' + (data.error || 'No se pudo obtener URL de autenticación'));
    }
  } catch (err) {
    console.error('Error iniciando auth:', err);
    alert('Error: ' + err.message);
  }
}

async function finishMLAuth(code, userId) {
  try {
    const response = await fetch('/api/auth/callback?code=' + code);
    const data = await response.json();

    if (data.access_token) {
      // Guardar el token en el servidor
      const saveResponse = await fetch('/api/ml/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          access_token: data.access_token,
          user_id: userId || data.user_id,
        }),
      });

      const saveData = await saveResponse.json();
      if (saveData.ok) {
        // Cerrar ventana popup si existe
        if (window.mlAuthWindow) window.mlAuthWindow.close();

        // Actualizar UI
        await updateMLStatus();
        alert('✅ Conectado a Mercado Libre exitosamente');
        window.mlAuthPending = false;
      } else {
        alert('Error: ' + (saveData.error || 'No se pudo guardar token'));
      }
    } else {
      alert('Error: ' + (data.error || 'No se pudo obtener token'));
    }
  } catch (err) {
    console.error('Error en callback:', err);
    alert('Error: ' + err.message);
  }
}

async function updateMLStatus() {
  try {
    const response = await fetch('/api/ml/status');
    const status = await response.json();

    const btn = document.getElementById('ml-connect-btn');
    if (btn) {
      if (status.connected) {
        btn.textContent = '✅ Conectado a Mercado Libre';
        btn.disabled = true;
        btn.style.opacity = '0.6';
      } else {
        btn.textContent = '🔗 Conectar Mercado Libre';
        btn.disabled = false;
        btn.style.opacity = '1';
      }
    }
  } catch (err) {
    console.error('Error obteniendo status:', err);
  }
}

// Verificar si estamos en el callback
if (new URLSearchParams(window.location.search).get('code')) {
  const code = new URLSearchParams(window.location.search).get('code');
  finishMLAuth(code);
}

// Actualizar status al cargar
document.addEventListener('DOMContentLoaded', updateMLStatus);
