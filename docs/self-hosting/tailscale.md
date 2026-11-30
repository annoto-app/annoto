# Tailscale

[Tailscale](https://tailscale.com) joins your devices in a private network, the tailnet, and gives each
machine an HTTPS name with its certificate. A server there has no public address: only your devices
reach it. Any computer that stays on works: a desktop at home, a mini PC, a NAS.

1. In the Tailscale admin console, turn on **MagicDNS** and **HTTPS certificates**. Without them the phone
   cannot find or trust the server's address.
2. Start the server on that computer, with [Docker](docker.md) (port 8080) or
   [from source](README.md#from-source) (port 8787).
3. Put it on the tailnet over HTTPS, with the port from step 2:

   ```sh
   tailscale serve --bg 8080
   ```

4. Open `https://<machine>.<tailnet>.ts.net` on a device in the tailnet and
   [create the vault](../sync.md). Each device keeps Tailscale on while Annoto syncs.
