const mysql = require('mysql2/promise');
const express = require('express');
const path = require('path');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const { initDatabase, dropDatabase } = require('./database');
const { insertUser, insertBand, insertReview, insertMessage, insertPublicEvent, insertPrivateEvent } = require('./databaseInsert');
const { users, bands,public_events,private_events, reviews, messages } = require('./resources');
const { getAllUsers, getUserByCredentials, updateUser, deleteUser, checkGlobalUniqueness } = require('./databaseQueriesUsers');
const { checkBandExists, getReviews, updateReviewStatus, deleteReview } = require('./databaseQueriesReviews');
const { getAdminStats } = require('./databaseQueriesAdmin');
const {getAllPublicEvents, smartSearchBands, getAllBands, getBandByCredentials, deleteBand, updateBand, insertPublicEventRecord, 
    getBandPublicEvents, deletePublicEvent, getBandProfile, checkBandAvailability, updatePublicEvent} = require('./databaseQueriesBands');
const { GoogleGenAI } = require('@google/genai');
const app = express();
const PORT = 3000;

app.use(express.json()); // Parse JSON bodies
app.use(express.urlencoded({ extended: true })); // Parses URL-encoded bodies
app.use(session({
    secret: 'poli-mistiko-klidi-123',
    resave: false,
    saveUninitialized: true,
    cookie: { maxAge: 2 * 60 * 60 * 1000 } // Cookie expires after 2 hours
}));
app.get('/', (req, res) => { // Route to serve login.html at root
  res.redirect('/login.html');
});
app.use(express.static('public'));

let connection;
async function getConnection() {
  if (!connection) {
    connection = await mysql.createConnection({
      host: "localhost",
      port: 3306,
      user: "root",
      password: "",
      database: "HY359_2025",
    });
    console.log('MySQL connection established.');
  }
  return connection;
}

// Part 1: AJAX Check for Duplicates (Username/Email)
app.get('/check-availability', async (req, res) => {
  const { field, value } = req.query;
  try {
    const exists = await checkGlobalUniqueness(field, value);

    if (exists) {
      // 403 Forbidden if user/band exists
      return res.status(403).json({ available: false, message: `${field} is already taken` });
    }

    return res.status(200).json({ available: true, message: `${field} is available` });
  } 
  catch (err) {
    return res.status(500).json({ error: "Database error: " + err.message });
  }
});


// Part 1: Registration
app.post('/register', async (req, res) => {
  const data = req.body;

  try {
    // Server-side duplicate check
    const userExists = await checkGlobalUniqueness('username', data.username);
    const emailExists = await checkGlobalUniqueness('email', data.email);
    const telephoneExists = await checkGlobalUniqueness('telephone', data.telephone);
    if (userExists || emailExists || telephoneExists) {
        return res.status(403).json({ error: "Username, Email or Telephone already exists" });
    }

    // Determine if it is a Band or a User, based on the form data
    if (data.band_name) {
      await insertBand(data);
    } 
    else {
      // Assign defaults for lat/lon if not provided
      data.lat = data.lat || 0;
      data.lon = data.lon || 0;
      await insertUser(data);
    }

    // Success (Return code 200 and the submitted data)
    res.status(200).json({ 
      message: "Η εγγραφή σας πραγματοποιήθηκε επιτυχώς", 
      userData: data 
    });
  } 
  catch (err) {
    console.error(err);
    res.status(500).json({ error: "Η εγγραφή απέτυχε: " + err.message });
  }
});


// Project: New Login handles admin, user and band login
app.post('/login', async (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ error: "Missing credentials" });
    }

    try {
        if (username === 'admin' && password === 'admiN12@*') {
            req.session.loggedUser = { username: 'admin' };
            req.session.userType = 'admin';
            return res.status(200).json({ message: "Login successful", type: 'admin' });
        }

        const bandMatches = await getBandByCredentials(username, password);
        if (bandMatches.length > 0) {
            req.session.loggedUser = bandMatches[0];
            req.session.userType = 'band';
            return res.status(200).json({ message: "Login successful", type: 'band' });
        }

        const userMatches = await getUserByCredentials(username, password);
        if (userMatches.length > 0) {
            const userFound = userMatches[0]; 

            req.session.loggedUser = userFound;
            req.session.userType = 'user';

            return res.json({
                message: "Login successful",
                type: "user",
                user: {
                    id: userFound.user_id,
                    username: userFound.username,
                    email: userFound.email,
                    lat: userFound.lat,
                    lon: userFound.lon
                }
            });
        }

        res.status(401).json({ error: "Invalid username or password" });

    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Project 3.1: Check that client trying to access admin page is logged in as admin
app.get('/admin.html', (req, res) => {
    if (req.session.loggedUser && req.session.userType === 'admin') {
        res.sendFile(path.join(__dirname, 'private', 'admin.html'));
    } else {
        res.redirect('/login.html');
    }
});
// Project 3.3: Check that client trying to access band page is logged in as band
app.get('/band_page.html', (req, res) => {
    if (req.session.loggedUser && req.session.userType === 'band') {
        res.sendFile(path.join(__dirname, 'private', 'band_page.html'));
    } else {
        res.redirect('/login.html');
    }
});
// Project 3.2: Check that client trying to access register user page is logged in as user
app.get('/user_profile.html', (req, res) => {
    if (req.session.loggedUser && req.session.userType === 'user') {
        res.sendFile(path.join(__dirname, 'private', 'user_profile.html'));
    } else {
        res.redirect('/login.html');
    }
});
app.get('/user_page.html', (req, res) => {
    if (req.session.loggedUser && req.session.userType === 'user') {
        res.sendFile(path.join(__dirname, 'private', 'user_page.html'));
    } else {
        res.redirect('/login.html');
    }
});

// Project 3.3: Get data for band page
app.get('/band/profile-data', (req, res) => {
    if (!req.session.loggedUser || req.session.userType !== 'band') {
        return res.status(401).json({ error: "Unauthorized" });
    }
    res.json(req.session.loggedUser);
});

// Part 2: Get user details if user is logged in
app.get('/profile-data', (req, res) => {
    if (!req.session.loggedUser) {
        return res.status(401).json({ error: "Not logged in" });
    }
    res.json({ user: req.session.loggedUser, type: req.session.userType });
});

// Part 2: Logout
app.post('/logout', (req, res) => {
    req.session.destroy(err => { // Destroy session cookie every time the user logs out
        if (err) return res.status(500).json({ error: "Logout failed" });
        res.clearCookie('connect.sid');
        res.status(200).json({ message: "Logout successful" });
    });
});

// Part 2: Update user details (except username and email)
app.put('/update-profile', async (req, res) => {
    if (!req.session.loggedUser) {
        return res.status(401).json({ error: "Not logged in" });
    }

    const currentUsername = req.session.loggedUser.username;
    const newData = req.body;

    try {
        const success = await updateUser(currentUsername, newData);
        if (success) {
            // Update session data to reflect changes immediately
            // We use spread syntax to keep ID/Username/Email from session and overwrite the rest from newData
            req.session.loggedUser = { 
                ...req.session.loggedUser, 
                ...newData, 
                // Ensure critical fields are NOT overwritten by client data
                username: currentUsername,
                email: req.session.loggedUser.email,
                user_id: req.session.loggedUser.user_id 
            };
            
            res.status(200).json({ message: "Profile updated successfully" });
        } else {
            res.status(400).json({ error: "Update failed" });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Project 3.3: Update band details
app.put('/band/update-profile', async (req, res) => {
    if (!req.session.loggedUser || req.session.userType !== 'band') {
        return res.status(401).json({ error: "Unauthorized" });
    }

    const currentUsername = req.session.loggedUser.username;
    const newData = req.body;

    try {
        const success = await updateBand(currentUsername, newData);
        if (success) {
            // Update session so the UI stays in sync
            req.session.loggedUser = { 
                ...req.session.loggedUser, 
                ...newData,
                username: currentUsername,
                email: req.session.loggedUser.email,
                band_id: req.session.loggedUser.band_id
            };
            res.status(200).json({ message: "Band profile updated successfully!" });
        } else {
            res.status(400).json({ error: "Update failed" });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Project 3.1: Get statistics for Google graphs
app.get('/admin/stats', async (req, res) => {
    try {
        const stats = await getAdminStats();
        res.json(stats);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Project 3.1: Delete User/Band with given id
app.delete('/admin/delete/:type/:username', async (req, res) => {
    const { type, username } = req.params;
    try {
        let resultMessage;
        if (type === 'band') {
            resultMessage = await deleteBand(username); // From databaseQueriesBands.js
        } else {
            resultMessage = await deleteUser(username); // From databaseQueriesUsers.js
        }
        // resultMessage returns 'User deleted successfully' or 'No user found'
        const statusCode = resultMessage.includes('successfully') ? 200 : 404;
        res.status(statusCode).json({ message: resultMessage });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Project 3.1: Update Review status 
app.put('/admin/update-review/:review_id/:status', async (req, res) => {
    const { review_id, status } = req.params;
    // Check that status is published or rejected
    if (!['published', 'rejected'].includes(status)) {
        return res.status(400).json({ error: "Invalid status value. Use 'published' or 'rejected'." });
    }
    try {
        const success = await updateReviewStatus(review_id, status);
        if (success) {
            res.status(200).json({ 
                message: `Review #${review_id} has been ${status}.` 
            });
        } else {
            res.status(404).json({ error: "Review ID not found in the database." });
        }
    } catch (err) {
        res.status(500).json({ error: "Database error: " + err.message });
    }
});

// Project 3.3: Post public event for bands
app.post('/band/public-events', async (req, res) => {
    if (!req.session.loggedUser || req.session.userType !== 'band') {
        return res.status(401).json({ error: "Unauthorized" });
    }
    try {
        const bandId = req.session.loggedUser.band_id;
        const { checkBandAvailability, insertPublicEventRecord } = require('./databaseQueriesBands');

        // Check Availability
        const isAvailable = await checkBandAvailability(bandId, req.body.event_datetime);
        if (!isAvailable) {
            return res.status(409).json({ error: "You already have an event scheduled for this date/time." });
        }

        // Insert
        await insertPublicEventRecord(bandId, req.body);
        res.status(201).json({ message: "Public event successfully inserted!" });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Project 3.3: Get public events for a specific band
app.get('/band/public-events', async (req, res) => {
    if (!req.session.loggedUser || req.session.userType !== 'band') {
        return res.status(401).json({ error: "Unauthorized" });
    }
    try {
        const events = await getBandPublicEvents(req.session.loggedUser.band_id);
        res.json(events);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Project 3.3: Update public event
app.put('/band/public-events/:id', async (req, res) => {
    if (!req.session.loggedUser || req.session.userType !== 'band') {
        return res.status(401).json({ error: "Unauthorized" });
    }
    
    const eventId = req.params.id;
    const bandId = req.session.loggedUser.band_id;
    const { checkBandAvailability, updatePublicEvent } = require('./databaseQueriesBands');

    try {
        // 1. Check Availability (Excluding current event ID so we can save without changing date)
        const isAvailable = await checkBandAvailability(bandId, req.body.event_datetime, eventId);
        if (!isAvailable) {
            return res.status(409).json({ error: "Date conflict: You have another event at this time." });
        }

        // 2. Update
        const success = await updatePublicEvent(eventId, bandId, req.body);
        if (success) {
            res.json({ message: "Event updated successfully." });
        } else {
            res.status(404).json({ error: "Event not found or permission denied." });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Project 3.3: Delete a public event
app.delete('/band/public-events/:id', async (req, res) => {
    if (!req.session.loggedUser || req.session.userType !== 'band') {
        return res.status(401).json({ error: "Unauthorized" });
    }

    const eventId = req.params.id;
    const bandId = req.session.loggedUser.band_id;

    try {
        const conn = await getConnection();
        
        // 1. Fetch the event first to check the date
        const [rows] = await conn.execute(
            'SELECT event_datetime FROM public_events WHERE public_event_id = ? AND band_id = ?', 
            [eventId, bandId]
        );

        if (rows.length === 0) {
            return res.status(404).json({ error: "Event not found." });
        }

        const eventDate = new Date(rows[0].event_datetime);
        const now = new Date();
        // 2. Check if the event is in the past
        if (eventDate <= now) {
            return res.status(403).json({ error: "Cannot delete past events." });
        }

        await deletePublicEvent(eventId, bandId);
        res.status(200).json({ message: "Event deleted successfully." });

    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


app.get('/initdb', async (req, res) => {
  try {
    const result = await initDatabase();
    res.send(result);
  } catch (error) {
    res.status(500).send(error.message);
  }
});


app.get('/insertRecords', async (req, res) => {
  try {
    for(const user of users)
      var result = await insertUser(user);
    for(const band of bands)
      var result = await insertBand(band);
    for(const pev of public_events)
      var result = await insertPublicEvent(pev);    
    for(const rev of reviews)
      var result = await insertReview(rev);    
    for(const priv of private_events)
      var result = await insertPrivateEvent(priv);    
    for(const msg of messages)
      var result = await insertMessage(msg);
    res.send(result);
  } catch (error) {
    console.log(error.message)
    res.status(500).send(error.message);
  }
});


app.get('/dropdb', async (req, res) => {
  try {
    const message = await dropDatabase();
    res.send(message);
  } catch (error) {
    res.status(500).send(error.message);
  }
});

app.get('/users', async (req, res) => {
  try {
    const users = await getAllUsers();
    res.json(users);
  } catch (error) {
    res.status(500).send(error.message);
  }
});


app.get('/users/details', async (req, res) => {
  const { username, password } = req.query;
  if (!username || !password) {
    return res.status(400).json({ error: 'Missing username or password' });
  }

  try {
    const users = await getUserByCredentials(username, password);

    if (users.length > 0) {
      res.json(users[0]);
    } else {
      res.status(401).json({ error: 'Invalid username or password' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/band-profile/:id', async (req, res) => {
    const bandId = req.params.id;
    try {
        const profileData = await getBandProfile(bandId);
        
        if (profileData) {
            res.json(profileData);
        } else {
            res.status(404).json({ error: "Band not found" });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/bands', async (req, res) => {
    try {
        const bands = await getAllBands();
        res.json(bands);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/smart-search', async (req, res) => {
    const prompt = req.query.prompt;
    
    if (!prompt) {
        return res.status(400).json({ error: "No prompt provided" });
    }

    try {
        const results = await smartSearchBands(prompt);
        res.json(results);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/public-events', async (req, res) => {
    try {
        const events = await getAllPublicEvents();
        res.json(events);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

const ai = new GoogleGenAI({ apiKey: 'AIzaSyD7uJBly3JVNJyEWuKmTdpktEzHRtUUC0E' }); 

app.post('/api/ask-ai', async (req, res) => {
    const { prompt } = req.body;

    if (!prompt || prompt.trim() === '') {
        return res.status(400).json({ error: 'Prompt is required' });
    }

    try {
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt,
        });
        res.json({ text: response.text });
        
    } catch (error) {
        console.error('Error calling Gemini API:', error);
        res.status(500).json({ error: 'Failed to generate content' });
    }
});

app.get('/api/user/:id', async (req, res) => {
    const requestedId = req.params.id;
    
    const sql = `
        SELECT user_id, username, email, firstname, lastname, birthdate, gender, country, city, address, telephone 
        FROM users 
        WHERE user_id = ?`;
    
    try {
        const conn = await getConnection();
        const [rows] = await conn.execute(sql, [requestedId]);
        
        if (rows.length > 0) {
            res.json(rows[0]);
        } else {
            res.status(404).json({ error: "User not found" });
        }
    } catch (err) {
        console.error("Database Error inside GET /api/user:", err);
        res.status(500).json({ error: "Database error" });
    }
});

app.put('/api/user/:id', async (req, res) => {
    const requestedId = req.params.id;
    const { firstname, lastname, birthdate, gender, country, city, address, telephone, password } = req.body;

    try {
        const conn = await getConnection();
        
        let sql = `UPDATE users SET firstname=?, lastname=?, birthdate=?, gender=?, country=?, city=?, address=?, telephone=? WHERE user_id=?`;
        let params = [firstname, lastname, birthdate, gender, country, city, address, telephone, requestedId];

        if (password && password.trim() !== "") {
            sql = `UPDATE users SET firstname=?, lastname=?, birthdate=?, gender=?, country=?, city=?, address=?, telephone=?, password=? WHERE user_id=?`;
            params = [firstname, lastname, birthdate, gender, country, city, address, telephone, password, requestedId];
        }

        await conn.execute(sql, params);
        res.json({ success: true, message: "Profile updated" });

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Update failed" });
    }
});

// --- CREATE NEW PRIVATE BOOKING ---
app.post('/api/book-event', async (req, res) => {
    const { userId, bandId, eventType, datetime, city, address, description } = req.body;

    if (!userId || !bandId || !eventType || !datetime || !city || !address) {
        return res.status(400).json({ error: "Please fill all required fields." });
    }

    // 1. Υπολογισμός Τιμής (Hardcoded βάσει τύπου)
    let price = 0;
    if (eventType === 'Wedding') price = 1000;
    else if (eventType === 'Baptism') price = 700;
    else if (eventType === 'Party') price = 500;

    // 2. Εισαγωγή στη βάση (Προσθέσαμε το 'price')
    const sql = `
        INSERT INTO private_events 
        (user_id, band_id, event_type, event_datetime, event_city, event_address, event_description, price, status, band_decision, event_lat, event_lon) 
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'requested', 'pending', 0, 0)
    `;

    try {
        const conn = await getConnection();
        // Πέρναμε το 'price' ως παράμετρο στο SQL
        await conn.execute(sql, [userId, bandId, eventType, datetime, city, address, description, price]);
        
        res.json({ success: true, message: `Booking sent! Estimated cost: ${price}€` });
    } catch (err) {
        console.error("Booking Insert Error:", err);
        res.status(500).json({ error: "Failed to create booking." });
    }
});
//GET BOOKING
app.post('/api/review-band', async (req, res) => {
    const { sender, bandName, rating, review } = req.body;

    if (!sender || !bandName || !rating || !review) {
        return res.status(400).json({ error: "Missing required fields." });
    }

    const sql = `
        INSERT INTO reviews (sender, band_name, review, rating, status, date_time) 
        VALUES (?, ?, ?, ?, 'pending', NOW())
    `;

    try {
        const conn = await getConnection();
        await conn.execute(sql, [sender, bandName, review, rating]);
        
        res.json({ success: true, message: "Review submitted successfully!" });
    } catch (err) {
        console.error("Review SQL Error:", err);
        res.status(500).json({ error: "Database error during review submission." });
    }
});

app.get('/api/user-bookings/:id', async (req, res) => {
    const userId = req.params.id;
    
    // JOIN για να πάρουμε το όνομα της μπάντας.
    // Αν ο πίνακας με τις μπάντες λέγεται 'users', άλλαξε το 'bands' σε 'users' και το 'band_id' σε 'user_id'
    const sql = `
        SELECT p.*, b.band_name 
        FROM private_events p 
        JOIN bands b ON p.band_id = b.band_id 
        WHERE p.user_id = ? 
        ORDER BY p.event_datetime DESC
    `;

    try {
        const conn = await getConnection();
        const [rows] = await conn.execute(sql, [userId]);
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to fetch bookings" });
    }
});

// --- UPDATE BOOKING (EDIT) ---
app.put('/api/booking/:id', async (req, res) => {
    const eventId = req.params.id;
    const { datetime, city, address, description, eventType } = req.body;

    const sql = `
        UPDATE private_events 
        SET event_datetime=?, event_city=?, event_address=?, event_description=?, event_type=?
        WHERE private_event_id=?
    `;

    try {
        const conn = await getConnection();
        await conn.execute(sql, [datetime, city, address, description, eventType, eventId]);
        res.json({ success: true, message: "Booking updated" });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Update failed" });
    }
});

// --- DELETE BOOKING (CANCEL) ---
app.delete('/api/booking/:id', async (req, res) => {
    const eventId = req.params.id;
    const sql = `DELETE FROM private_events WHERE private_event_id=?`;

    try {
        const conn = await getConnection();
        await conn.execute(sql, [eventId]);
        res.json({ success: true, message: "Booking cancelled" });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Delete failed" });
    }
});

// --- GET BAND REQUESTS (Incoming Bookings) ---
app.get('/api/band-requests/:bandId', async (req, res) => {
    const bandId = req.params.bandId;

    // Συνδέουμε τον πίνακα private_events με τον users για να πάρουμε όνομα πελάτη
    const sql = `
        SELECT p.*, u.firstname, u.lastname, u.email, u.telephone
        FROM private_events p
        JOIN users u ON p.user_id = u.user_id
        WHERE p.band_id = ?
        ORDER BY p.event_datetime ASC
    `;

    try {
        const conn = await getConnection();
        const [rows] = await conn.execute(sql, [bandId]);
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to fetch requests" });
    }
});

// --- RESPOND TO REQUEST (Accept/Decline) ---
app.put('/api/respond-request', async (req, res) => {
    const { eventId, decision, replyMessage } = req.body;

    // decision: 'accepted' ή 'declined'
    // Αν Accepted -> status = 'to be done' (βάσει του screenshot σου)
    // Αν Declined -> status = 'rejected'
    
    let newStatus = 'requested';
    if (decision === 'accepted') newStatus = 'to be done';
    if (decision === 'declined') newStatus = 'rejected';

    const sql = `
        UPDATE private_events 
        SET status = ?, band_decision = ?
        WHERE private_event_id = ?
    `;

    try {
        const conn = await getConnection();
        await conn.execute(sql, [newStatus, replyMessage, eventId]);
        res.json({ success: true, message: "Response sent successfully!" });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to save response" });
    }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});