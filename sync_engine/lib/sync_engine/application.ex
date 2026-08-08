defmodule SyncEngine.Application do
  use Application

  @impl true
  def start(_type, _args) do
    children = [
      {Phoenix.PubSub, name: SyncEngine.PubSub},
      SyncEngine.OpStore,
      SyncEngineWeb.Endpoint
    ]

    Supervisor.start_link(children, strategy: :one_for_one, name: SyncEngine.Supervisor)
  end
end
