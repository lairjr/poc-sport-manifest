defmodule SyncEngineWeb.GameChannel do
  @moduledoc """
  One topic per game: `game:<game_id>`.

  - join with %{"after_seq" => n} → reply carries the backlog (catch-up replay)
    so a late subscriber (projection service) still sees every op, in order.
  - "operation" push → seq assigned, stored, "operation_applied" broadcast to
    every other subscriber (mirror clients, projection service).
  - "end_game" push → ended marker stored, "game_ended" broadcast.
  """

  use Phoenix.Channel

  alias SyncEngine.OpStore

  @impl true
  def join("game:" <> game_id, params, socket) do
    after_seq = Map.get(params, "after_seq", 0)
    backlog = OpStore.backlog(game_id, after_seq)
    {:ok, backlog, assign(socket, :game_id, game_id)}
  end

  @impl true
  def handle_in("operation", %{"op" => op}, socket) do
    seq = OpStore.append(socket.assigns.game_id, op)
    broadcast_from!(socket, "operation_applied", %{"seq" => seq, "op" => op})
    {:reply, {:ok, %{"seq" => seq}}, socket}
  end

  @impl true
  def handle_in("end_game", %{"final_clock" => final_clock}, socket) do
    OpStore.mark_ended(socket.assigns.game_id, final_clock)
    broadcast_from!(socket, "game_ended", %{"final_clock" => final_clock})
    {:reply, :ok, socket}
  end
end
