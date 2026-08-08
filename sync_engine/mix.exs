defmodule SyncEngine.MixProject do
  use Mix.Project

  def project do
    [
      app: :sync_engine,
      version: "0.1.0-poc",
      elixir: "~> 1.15",
      start_permanent: false,
      deps: deps()
    ]
  end

  def application do
    [
      mod: {SyncEngine.Application, []},
      extra_applications: [:logger]
    ]
  end

  defp deps do
    [
      {:phoenix, "~> 1.7"},
      {:plug_cowboy, "~> 2.7"},
      {:jason, "~> 1.4"}
    ]
  end
end
