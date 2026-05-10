const mysql = require('mysql2/promise');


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


// New function to retrieve all bands
async function getAllBands() {
  try {
    const conn = await getConnection();
    const [rows] = await conn.query('SELECT * FROM bands');
    return rows;
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

async function getBandByCredentials(username, password) {
  try {
    const conn = await getConnection();

    const selectQuery = `
      SELECT * FROM bands
      WHERE username = ? AND password = ?
    `;

    const [rows] = await conn.execute(selectQuery, [username, password]);

    return rows; // returns an array of matching bands (likely 0 or 1)
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

async function deleteBand(username) {
  try {
    const conn = await getConnection();

    const deleteQuery = `
      DELETE FROM bands
      WHERE username = ?
    `;

    const [result] = await conn.execute(deleteQuery, [username]);

    if (result.affectedRows === 0) {
      return 'No band found with that username.';
    }

    return 'Band deleted successfully.';
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

async function updateBand(username, data) {
  try {
    const conn = await getConnection();
    const updateQuery = `
      UPDATE bands
      SET password = ?, band_name = ?, music_genres = ?, band_description = ?, members_number = ?, 
      foundedYear = ?, band_city = ?, telephone = ?, webpage = ?, photo = ? WHERE username = ?
    `;
    const [result] = await conn.execute(updateQuery, [
      data.password,
      data.band_name,
      data.music_genres,
      data.band_description,
      data.members_number,
      data.foundedYear,
      data.band_city,
      data.telephone,
      data.webpage || "",
      data.photo || "",
      username
    ]);
    return result.affectedRows > 0;
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

async function checkBandAvailability(bandId, datetime, excludeEventId = null) {
  try {
    const conn = await getConnection();
    
    // Check Public Events
    let sqlPublic = 'SELECT count(*) as count FROM public_events WHERE band_id = ? AND event_datetime = ?';
    const paramsPublic = [bandId, datetime];
    
    if (excludeEventId) {
        sqlPublic += ' AND public_event_id != ?';
        paramsPublic.push(excludeEventId);
    }
    
    const [rowsPublic] = await conn.execute(sqlPublic, paramsPublic);
    if (rowsPublic[0].count > 0) return false; // Busy in public event

    // Check Private Events (Only checks 'confirmed' or 'to be done' events ideally, but for now we check all)
    const sqlPrivate = 'SELECT count(*) as count FROM private_events WHERE band_id = ? AND event_datetime = ?';
    const [rowsPrivate] = await conn.execute(sqlPrivate, [bandId, datetime]);
    
    if (rowsPrivate[0].count > 0) return false; // Busy in private event

    return true; // Available
  } catch (err) {
    throw new Error('DB Check error: ' + err.message);
  }
}

async function insertPublicEventRecord(bandId, data) {
  try {
    const conn = await getConnection();
    const insertQuery = `
      INSERT INTO public_events (
        band_id, event_type, event_datetime, event_description, 
        participants_price, event_city, event_address, event_lat, event_lon
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const [result] = await conn.execute(insertQuery, [
      bandId,
      data.event_type,
      data.event_datetime,
      data.event_description,
      data.participants_price,
      data.event_city,
      data.event_address,
      data.event_lat || 0,
      data.event_lon || 0
    ]);
    return result.insertId;
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

async function updatePublicEvent(eventId, bandId, data) {
    try {
        const conn = await getConnection();
        // Securely update only if band_id matches
        const query = `
            UPDATE public_events 
            SET event_type=?, event_datetime=?, event_description=?, 
                participants_price=?, event_city=?, event_address=?, event_lat=?, event_lon=?
            WHERE public_event_id=? AND band_id=?
        `;
        
        const [result] = await conn.execute(query, [
            data.event_type,
            data.event_datetime,
            data.event_description,
            data.participants_price,
            data.event_city,
            data.event_address,
            data.event_lat,
            data.event_lon,
            eventId,
            bandId
        ]);
        return result.affectedRows > 0;
    } catch (err) {
        throw new Error('DB Update error: ' + err.message);
    }
}

async function getBandPublicEvents(bandId) {
  try {
    const conn = await getConnection();
    const [rows] = await conn.execute(
      'SELECT * FROM public_events WHERE band_id = ? ORDER BY event_datetime DESC',
      [bandId]
    );
    return rows;
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

async function deletePublicEvent(eventId, bandId) {
  try {
    const conn = await getConnection();
    // Check both event_id and band_id to ensure a band can only delete their own events
    const query = 'DELETE FROM public_events WHERE public_event_id = ? AND band_id = ?';
    const [result] = await conn.execute(query, [eventId, bandId]);
    return result.affectedRows > 0;
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

async function getBandProfile(bandId) {
  try {
    const conn = await getConnection();

    // 1. Βασικά Στοιχεία Μπάντας
    const [bandRows] = await conn.execute(`
      SELECT band_name, music_genres, band_description, members_number, 
             foundedYear, band_city, telephone, webpage, photo 
      FROM bands WHERE band_id = ?
    `, [bandId]);

    if (bandRows.length === 0) return null;
    const bandInfo = bandRows[0];

    // 2. Public Events
    const [publicEvents] = await conn.execute(`
      SELECT * FROM public_events 
      WHERE band_id = ? 
      ORDER BY event_datetime DESC
    `, [bandId]);

    // 3. Private Events (Μόνο ημερομηνία για τα accepted/done)
    const [privateEvents] = await conn.execute(`
      SELECT event_datetime 
      FROM private_events 
      WHERE band_id = ? AND (band_decision = 'accepted' OR status = 'done')
      ORDER BY event_datetime DESC
    `, [bandId]);

    // 4. Reviews (Βάσει ονόματος)
    const [reviews] = await conn.execute(`
      SELECT sender, review, rating, date_time 
      FROM reviews 
      WHERE band_name = ? AND status = 'published'
      ORDER BY date_time DESC
    `, [bandInfo.band_name]);

    return {
      info: bandInfo,
      public_events: publicEvents,
      private_events: privateEvents,
      reviews: reviews
    };
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

async function smartSearchBands(userPrompt) {
    try {
        const conn = await getConnection();
        const prompt = userPrompt.toLowerCase();
        
        let sql = "SELECT * FROM bands WHERE 1=1";
        let params = [];
        
        const genres = ['rock', 'jazz', 'pop', 'metal', 'folk', 'electronic', 'funk', 'blues', 'reggae', 'indie', 'classical'];
        for (const genre of genres) {
            if (prompt.includes(genre)) {
                sql += " AND music_genres LIKE ?";
                params.push(`%${genre}%`);
            }
        }

        const cities = ['heraklion', 'chania', 'rethymno', 'lasithi', 'agios nikolaos', 'sitia', 'ierapetra'];
        for (const city of cities) {
            if (prompt.includes(city)) {
                sql += " AND band_city LIKE ?";
                params.push(`%${city}%`);
            }
        }

        const yearMatch = prompt.match(/(19|20)\d{2}/); 
        if (yearMatch) {
            const year = yearMatch[0];
            if (prompt.includes("before")) {
                sql += " AND foundedYear < ?";
            } else {
                sql += " AND foundedYear >= ?";
            }
            params.push(year);
        }

        
        const memberMatch = prompt.match(/(\d+)\s+members/);
        if (memberMatch) {
             sql += " AND members_number = ?";
             params.push(memberMatch[1]);
        }
        
        const [rows] = await conn.execute(sql, params);
        return rows;

    } catch (err) {
        throw new Error('Smart Search Error: ' + err.message);
    }
}

async function getAllPublicEvents() {
  try {
    const conn = await getConnection();
    // Προσθέσαμε το b.music_genres στο SELECT
    const [rows] = await conn.execute(`
      SELECT pe.*, b.band_name, b.music_genres
      FROM public_events pe
      JOIN bands b ON pe.band_id = b.band_id
      ORDER BY pe.event_datetime ASC
    `);
    return rows;
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

module.exports = {getAllBands, getBandByCredentials, deleteBand, updateBand, insertPublicEventRecord, getBandPublicEvents, 
                  deletePublicEvent, getBandProfile, checkBandAvailability, updatePublicEvent, smartSearchBands, getAllPublicEvents};
