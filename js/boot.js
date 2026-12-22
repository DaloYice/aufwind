// Hell/Dunkel vor dem ersten Zeichnen setzen (kein Aufblitzen). Eigene Datei statt eingebettetem Skript,
// damit die Content-Security-Policy keine eingebetteten Skripte erlauben muss (ab v0.24.0).
try {
  const st = JSON.parse(localStorage.getItem('aufwind:v1') || '{}').settings || {};
  const r = document.documentElement;
  if (st.theme) r.dataset.theme = st.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : st.theme;
} catch { /* ohne gespeicherte Einstellungen */ }
