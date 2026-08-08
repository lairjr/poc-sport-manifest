defmodule SyncEngine.OpStore do
  @moduledoc """
  Append-only operation log per game, server-assigned monotonic seq.
  In-memory Agent — this PoC proves broadcast/stream mechanics, not durability.
  """

  use Agent

  def start_link(_opts) do
    Agent.start_link(fn -> %{} end, name: __MODULE__)
  end

  @doc "Appends an op, returns its assigned seq (1-based)."
  def append(game_id, op) do
    Agent.get_and_update(__MODULE__, fn state ->
      game = Map.get(state, game_id, %{ops: [], ended: nil})
      seq = length(game.ops) + 1
      entry = %{"seq" => seq, "op" => op}
      {seq, Map.put(state, game_id, %{game | ops: [entry | game.ops]})}
    end)
  end

  @doc "All ops with seq > after_seq, in order, plus the ended marker if set."
  def backlog(game_id, after_seq) do
    Agent.get(__MODULE__, fn state ->
      game = Map.get(state, game_id, %{ops: [], ended: nil})

      ops =
        game.ops
        |> Enum.reverse()
        |> Enum.filter(fn %{"seq" => seq} -> seq > after_seq end)

      %{"ops" => ops, "ended" => game.ended}
    end)
  end

  def mark_ended(game_id, final_clock) do
    Agent.update(__MODULE__, fn state ->
      game = Map.get(state, game_id, %{ops: [], ended: nil})
      Map.put(state, game_id, %{game | ended: final_clock})
    end)
  end
end
