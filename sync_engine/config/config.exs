import Config

config :sync_engine, SyncEngineWeb.Endpoint,
  http: [ip: {0, 0, 0, 0}, port: 4000],
  server: true,
  # PoC only — throwaway secret, no auth anywhere in this app
  secret_key_base: String.duplicate("poc-sport-manifest-disposable-", 3),
  check_origin: false,
  pubsub_server: SyncEngine.PubSub

config :logger, level: :info
