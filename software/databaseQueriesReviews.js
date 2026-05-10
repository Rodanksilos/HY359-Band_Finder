const mysql = require('mysql2/promise');

let connection;
async function getConnection() {
  if (!connection) {
    connection = await mysql.createConnection({
      host: "localhost",
      port: 3306,
      user: "root",
      password: "",
      database: "HY359_2025" // We explicitly specify the DB here
    });
    console.log('MySQL connection established (Reviews).');
  }
  return connection;
}


// Check if a band exists (used by Post review)
async function checkBandExists(bandName) {
    const conn = await getConnection();
    const [rows] = await conn.execute('SELECT * FROM bands WHERE band_name = ?', [bandName]);
    return rows.length > 0;
}

// Get reviews
async function getReviews(bandName, ratingFrom, ratingTo) {
    const conn = await getConnection();
    
    // Only show published reviews
    let query = 'SELECT * FROM reviews WHERE status = "published"';
    const params = [];

    // Filter by band_name (if specific band is requested)
    if (bandName !== 'all') {
        query += ' AND band_name = ?';
        params.push(bandName);
    }

    // Filter by rating tange (if given)
    if (ratingFrom !== undefined && ratingTo !== undefined && ratingFrom !== "" && ratingTo !== "") {
        query += ' AND rating >= ? AND rating <= ?';
        params.push(ratingFrom, ratingTo);
    }

    const [rows] = await conn.execute(query, params);
    return rows;
}

// Update status
async function updateReviewStatus(reviewId, status) {
    const conn = await getConnection();
    
    // Check if review exists 
    const [check] = await conn.execute('SELECT * FROM reviews WHERE review_id = ?', [reviewId]);
    if (check.length === 0) return false;
    
    // Server checks that status matches with pending, published or rejected 
    await conn.execute('UPDATE reviews SET status = ? WHERE review_id = ?', [status, reviewId]);
    return true;
}

// Delete Review
async function deleteReview(reviewId) {
    const conn = await getConnection();
    const [result] = await conn.execute('DELETE FROM reviews WHERE review_id = ?', [reviewId]);
    return result.affectedRows > 0;
}

module.exports = { checkBandExists, getReviews, updateReviewStatus, deleteReview };