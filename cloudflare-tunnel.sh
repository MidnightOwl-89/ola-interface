#!/bin/bash
# Cloudflare quick tunnel for Ola Interface
# PM2 runs this and restarts it if it dies

exec /usr/local/bin/cloudflared tunnel --url http://localhost:3000 --no-autoupdate 2>&1
