const express = require("express");
const cors = require("cors");
const app = express();

app.use(cors());
app.use(express.json());

// In-memory stores
const chats = {}; // { chatId: { id, participants: [userId1, userId2?] } }
const messages = {}; // { chatId: [{ content, sender, timestamp }, ...] }
const clients = {}; // { chatId: Set<response> }

// Generate random 6-digit chatId (e.g., 472819)
function generateChatId() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// Create a new chat with one participant
app.post("/create_chat", (req, res) => {
  const { userId } = req.body;
  if (!userId) {
    return res.status(400).json({ error: "userId required" });
  }

  // Generate unique chatId
  let chatId;
  do {
    chatId = generateChatId();
  } while (chats[chatId]);

  chats[chatId] = { id: chatId, participants: [userId] };
  messages[chatId] = [];

  res.status(201).json({ message: "Chat created", chatId });
});

// Join an existing chat
app.post("/join_chat", (req, res) => {
  const { chatId, userId } = req.body;
  if (!chatId || !userId) {
    return res.status(400).json({ error: "chatId and userId required" });
  }

  const chat = chats[chatId];
  if (!chat) {
    return res.status(404).json({ error: "Chat not found" });
  }

  const alreadyInChat = chat.participants.includes(userId);
  if (alreadyInChat) {
    return res.status(200).json({ message: "Re-joined chat", chatId });
  }

  if (chat.participants.length >= 2) {
    return res.status(403).json({ error: "Chat is full (max 2 participants)" });
  }

  chat.participants.push(userId);
  return res.status(200).json({ message: "Joined chat", chatId });
});

// SSE endpoint for real-time updates
app.get("/stream", (req, res) => {
  const { chatId, userId } = req.query;
  if (!chatId || !userId) {
    return res.status(400).send("chatId and userId required");
  }
  if (!chats[chatId]) {
    return res.status(404).send("Chat not found");
  }

  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });

  res.write(":\n\n");

  if (!clients[chatId]) clients[chatId] = new Set();
  clients[chatId].add(res);

  // Send full chat history
  res.write(
    `event: history\ndata: ${JSON.stringify(messages[chatId] || [])}\n\n`,
  );

  // Broadcast "user joined" system message
  const joinMsg = {
    sender: `system`,
    content: `<b><code>${userId}</code></b> joined`,
    timestamp: new Date().toISOString(),
  };
  messages[chatId].push(joinMsg);
  clients[chatId].forEach((client) => {
    client.write(`event: user_activity\ndata: ${JSON.stringify(joinMsg)}\n\n`);
  });

  const keepAlive = setInterval(() => {
    res.write(":\n\n");
  }, 30000);

  req.on("close", () => {
    clearInterval(keepAlive);
    clients[chatId].delete(res);

    // Broadcast "user left" system message
    const leaveMsg = {
      sender: `system`,
      content: `<b><code>${userId}</code></b> left`,
      timestamp: new Date().toISOString(),
    };
    messages[chatId].push(leaveMsg);
    if (clients[chatId]) {
      clients[chatId].forEach((client) => {
        client.write(
          `event: user_activity\ndata: ${JSON.stringify(leaveMsg)}\n\n`,
        );
      });
    }
  });
});

// Send a message
app.post("/send_msg", (req, res) => {
  const { chatId, content, sender } = req.body;
  if (!chatId || !content || !sender) {
    return res
      .status(400)
      .json({ error: "chatId, content, and sender required" });
  }
  if (!chats[chatId]) {
    return res.status(404).json({ error: "Chat not found" });
  }
  if (!chats[chatId].participants.includes(sender)) {
    return res.status(403).json({ error: "Sender not in chat" });
  }

  const message = {
    chatId,
    content,
    sender,
    timestamp: new Date().toISOString(),
  };
  messages[chatId].push(message);

  if (clients[chatId]) {
    clients[chatId].forEach((client) => {
      client.write(`event: new_message\ndata: ${JSON.stringify(message)}\n\n`);
    });
  }

  res.status(201).json({ message: "Message sent" });
});

app.get("/", (req, res) => {
  res.type("html");
  res.sendFile(`${__dirname}/index.html`);
});

// Get chat history
app.get("/get_chat", (req, res) => {
  const chatId = req.query.chatId;
  if (!chatId) {
    return res.status(400).json({ error: "chatId required" });
  }
  if (!chats[chatId]) {
    return res.status(404).json({ error: "Chat not found" });
  }
  res.json(messages[chatId] || []);
});

const PORT = process.env.PORT || 4500;

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
