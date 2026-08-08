defmodule SyncEngineWeb.Endpoint do
  use Phoenix.Endpoint, otp_app: :sync_engine

  socket "/socket", SyncEngineWeb.UserSocket,
    websocket: true,
    longpoll: false

  plug :health

  def health(conn, _opts) do
    conn
    |> Plug.Conn.put_resp_content_type("application/json")
    |> Plug.Conn.send_resp(200, "{\"status\":\"ok\",\"app\":\"sync_engine disposable poc\"}")
  end
end
