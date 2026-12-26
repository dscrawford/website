{
  description = "DCrawWebsite — React + Rust/WASM personal site";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    rust-overlay = {
      url = "github:oxalica/rust-overlay";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = { self, nixpkgs, rust-overlay, flake-utils }:
    flake-utils.lib.eachDefaultSystem (system:
      let
        overlays = [ (import rust-overlay) ];
        pkgs = import nixpkgs { inherit system overlays; };

        rustToolchain = pkgs.rust-bin.stable.latest.default.override {
          extensions = [ "rust-src" "rust-analyzer" ];
          targets = [ "wasm32-unknown-unknown" ];
        };

        # --- WASM build: compile tetris-solver to WebAssembly ---
        # NOTE: wasm-bindgen version in Cargo.toml (=0.2.114) must match
        # the nixpkgs wasm-bindgen-cli version. Check with:
        #   nix eval nixpkgs#wasm-bindgen-cli.version
        wasmPkg = pkgs.rustPlatform.buildRustPackage {
          pname = "tetris-solver-wasm";
          version = "0.1.0";
          src = ./tetris-solver;
          cargoLock.lockFile = ./tetris-solver/Cargo.lock;

          nativeBuildInputs = [ pkgs.wasm-bindgen-cli pkgs.binaryen pkgs.lld ];

          # Use rustToolchain from rust-overlay (has wasm32 target)
          rustc = rustToolchain;
          cargo = rustToolchain;

          buildPhase = ''
            cargo build --release --target wasm32-unknown-unknown
            mkdir -p $out
            wasm-bindgen --target web --out-dir $out \
              target/wasm32-unknown-unknown/release/tetris_solver.wasm
            wasm-opt -Os $out/tetris_solver_bg.wasm -o $out/tetris_solver_bg.wasm
          '';

          installPhase = "true";

          # No native tests for a wasm-only crate
          doCheck = false;
        };

        # --- nginx config for production Docker image ---
        nginxConf = pkgs.writeText "nginx.conf" ''
          worker_processes 1;
          daemon off;
          error_log /dev/stderr;
          pid /tmp/nginx.pid;

          events {
            worker_connections 128;
          }

          http {
            include       ${pkgs.nginxMainline}/conf/mime.types;
            default_type  application/octet-stream;
            access_log    /dev/stdout;

            sendfile    on;
            tcp_nopush  on;
            gzip        on;
            gzip_types  text/css application/javascript application/wasm;

            client_body_temp_path /tmp/nginx_client_body;
            proxy_temp_path       /tmp/nginx_proxy;
            fastcgi_temp_path     /tmp/nginx_fastcgi;
            uwsgi_temp_path       /tmp/nginx_uwsgi;
            scgi_temp_path        /tmp/nginx_scgi;

            server {
              listen 80;
              root /var/www;
              index index.html;

              location /api/ {
                proxy_pass http://127.0.0.1:3001;
                proxy_set_header Host $host;
                proxy_set_header X-Real-IP $remote_addr;
              }

              # The HTML names hashed assets, so it must be revalidated on
              # every load; without this, nix's 1980 mtime makes browsers
              # treat it as fresh for years and keep an old bundle
              location / {
                try_files $uri $uri/ /index.html;
                add_header Cache-Control "no-cache";
              }

              # The sports app's service worker and manifest keep fixed
              # names, so they must not get the 1y immutable cache below
              location = /sports-sw.js {
                add_header Cache-Control "no-cache";
              }

              location = /sports.webmanifest {
                default_type application/manifest+json;
                add_header Cache-Control "no-cache";
              }

              location ~* \.(js|css|wasm|svg|ico|png|jpg|jpeg|gif|webp|woff2?)$ {
                expires 1y;
                add_header Cache-Control "public, immutable";
              }
            }
          }
        '';

        # --- Frontend build: npm + Vite → dist/ ---
        frontend = pkgs.buildNpmPackage {
          pname = "dcraw-website";
          version = "0.0.0";
          src = pkgs.lib.cleanSource ./.;

          npmDepsHash = "sha256-8Bx3TBO2AUukkKgABzXGxrjqBYx+2xBkf6Z90mdvVzI=";

          nativeBuildInputs = [ pkgs.nodejs_22 ];

          # Baked into the bundle and dist/version.json so installed apps can
          # tell when a newer deploy is live
          env.BUILD_ID = self.rev or self.dirtyRev or "dev";

          preBuild = ''
            # Inject pre-built WASM package so vite-plugin-wasm can find it
            rm -rf src/tetris-solver-pkg
            mkdir -p src/tetris-solver-pkg
            cp -r ${wasmPkg}/* src/tetris-solver-pkg/
          '';

          buildPhase = ''
            runHook preBuild
            npm run build
            runHook postBuild
          '';

          installPhase = ''
            cp -r dist $out
          '';
        };
        # --- Sports scores API: lazily fetches ESPN on request, memory cache ---
        serverPkg = pkgs.buildNpmPackage {
          pname = "dcraw-sports-server";
          version = "1.0.0";
          src = pkgs.lib.cleanSourceWith {
            src = ./server;
            filter = path: _type: !(pkgs.lib.hasInfix "node_modules" path);
          };

          npmDepsHash = "sha256-BKoqseH/NVZNlEpggnod2mu775HIMLeN2BOWdnchmSY=";

          dontNpmBuild = true;

          installPhase = ''
            mkdir -p $out
            cp -r node_modules src package.json $out/
          '';
        };

        # --- One-shot dev CLI: `nix run` boots redis + API + vite ---
        devCli = pkgs.writeShellApplication {
          name = "dcraw-dev";
          runtimeInputs = [
            rustToolchain
            pkgs.wasm-pack
            pkgs.wasm-bindgen-cli
            pkgs.binaryen
            pkgs.nodejs_22
            pkgs.redis
            pkgs.git
          ];
          text = ''
            ROOT=$(git rev-parse --show-toplevel 2>/dev/null || true)
            if [ -z "$ROOT" ] || [ ! -f "$ROOT/package.json" ]; then
              echo "dcraw-dev: run from inside the website repo checkout" >&2
              exit 1
            fi
            cd "$ROOT"

            [ -d node_modules ] || npm install
            [ -d server/node_modules ] || (cd server && npm install)
            [ -f src/tetris-solver-pkg/tetris_solver_bg.wasm ] || npm run wasm:build

            if ! redis-cli ping 2>/dev/null | grep -q PONG; then
              redis-server --daemonize yes --port 6379 --loglevel warning
              echo "dcraw-dev: redis started on :6379"
            fi

            exec npm run dev
          '';
        };
      in
      {
        packages.default = frontend;
        packages.dev-cli = devCli;

        apps.default = {
          type = "app";
          program = "${devCli}/bin/dcraw-dev";
        };
        apps.dev = {
          type = "app";
          program = "${devCli}/bin/dcraw-dev";
        };

        packages.dockerImage = pkgs.dockerTools.buildLayeredImage {
          name = "dcraw-website";
          tag = "latest";

          contents = [
            pkgs.nginxMainline
          ];

          extraCommands = ''
            mkdir -p var/www
            cp -r ${frontend}/* var/www/
            mkdir -p etc/nginx
            cp ${nginxConf} etc/nginx/nginx.conf
            mkdir -p var/log/nginx
            mkdir -p tmp

            # Provide passwd/group with nogroup for nginx
            mkdir -p etc
            echo 'root:x:0:0:root:/var/empty:/bin/sh' > etc/passwd
            echo 'nobody:x:65534:65534:nobody:/var/empty:/bin/sh' >> etc/passwd
            echo 'root:x:0:' > etc/group
            echo 'nobody:x:65534:' >> etc/group
            echo 'nogroup:x:65534:' >> etc/group
          '';

          config = {
            Cmd = [ "${pkgs.nginxMainline}/bin/nginx" "-c" "/etc/nginx/nginx.conf" ];
            ExposedPorts = { "80/tcp" = {}; };
          };
        };

        # Sidecar for the website pod: binds loopback only, nginx proxies
        # /api/ to it inside the shared pod network namespace
        packages.apiImage = pkgs.dockerTools.buildLayeredImage {
          name = "dcraw-website-api";
          tag = "latest";

          # CA bundle for outbound HTTPS (ESPN): the minimal image has no
          # /etc/ssl, and nix's node defers to the OpenSSL CA store
          contents = [ pkgs.cacert ];

          config = {
            Cmd = [ "${pkgs.nodejs_22}/bin/node" "${serverPkg}/src/index.js" ];
            Env = [
              "REDIS_URL=memory"
              "HOST=127.0.0.1"
              "PORT=3001"
              "SSL_CERT_FILE=${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt"
              "NIX_SSL_CERT_FILE=${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt"
              "NODE_OPTIONS=--use-openssl-ca"
            ];
          };
        };

        devShells.default = pkgs.mkShell {
          buildInputs = [
            # Rust
            rustToolchain
            pkgs.wasm-pack
            pkgs.wasm-bindgen-cli
            pkgs.binaryen          # wasm-opt

            # Node / JS
            pkgs.nodejs_22
            pkgs.nodePackages.npm

            # LSP / tooling
            pkgs.nodePackages.typescript-language-server
            pkgs.nodePackages.typescript

            # Backend
            pkgs.redis

            # Testing
            pkgs.chromium

            # Utilities
            pkgs.pkg-config
            pkgs.openssl
          ];

          shellHook = ''
            echo "🧱 DCrawWebsite dev shell"
            echo "  node  $(node --version)"
            echo "  rustc $(rustc --version)"
            echo "  wasm-pack $(wasm-pack --version)"

            # Auto-install node_modules if missing
            if [ ! -d node_modules ]; then
              echo "Installing npm dependencies..."
              npm install
            fi

            # Auto-install server deps if missing
            if [ -d server ] && [ ! -d server/node_modules ]; then
              echo "Installing server dependencies..."
              (cd server && npm install)
            fi

            # Start Redis if not already running
            if ! redis-cli ping 2>/dev/null | grep -q PONG; then
              redis-server --daemonize yes --port 6379 --loglevel warning
              echo "  redis started on :6379"
            fi
          '';
        };
      }
    );
}
