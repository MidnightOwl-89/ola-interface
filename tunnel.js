import localtunnel from 'localtunnel';

async function start() {
  try {
    const tunnel = await localtunnel({ port: 3000, subdomain: 'ola-emman' });
    console.log(`Tunnel URL: ${tunnel.url}`);
    console.log('Password (if asked): 187.77.210.177');

    tunnel.on('close', () => {
      console.log('Tunnel closed — restarting in 3s');
      setTimeout(start, 3000);
    });

    tunnel.on('error', (err) => {
      console.error('Tunnel error:', err.message);
      setTimeout(start, 3000);
    });
  } catch (err) {
    console.error('Failed to open tunnel:', err.message);
    setTimeout(start, 5000);
  }
}

start();
