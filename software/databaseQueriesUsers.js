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

// Part 1: Check if a value exists in either users or bands table
async function checkGlobalUniqueness(field, value) {
  try {
    const conn = await getConnection();
    // Check Users
    const [userRows] = await conn.execute(`SELECT * FROM users WHERE ${field} = ?`, [value]);
    // Check Bands
    const [bandRows] = await conn.execute(`SELECT * FROM bands WHERE ${field} = ?`, [value]);
    
    return (userRows.length > 0 || bandRows.length > 0);
  } catch (err) {
    throw new Error('Validation DB error: ' + err.message);
  }
}

// New function to retrieve all users (idk if it is used anywhere)
async function getAllUsers() {
  try {
    const conn = await getConnection();
    const [rows] = await conn.query('SELECT * FROM users');
    return rows;
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

// Part 2: Get user details
async function getUserByCredentials(username, password) {
  try {
    const conn = await getConnection();

    const selectQuery = `
      SELECT * FROM users
      WHERE username = ? AND password = ?
    `;

    const [rows] = await conn.execute(selectQuery, [username, password]);

    return rows; // returns an array of matching users (likely 0 or 1)
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}

// Part 2: changed updateUser() to change all fields except username and email 
async function updateUser(username, data) {
  try {
    const conn = await getConnection();
    
    const updateQuery = `
      UPDATE users 
      SET password=?, firstname=?, lastname=?, birthdate=?, gender=?, country=?, city=?, address=?, telephone=?, lat=?, lon=?
      WHERE username = ?
    `;

    const [result] = await conn.execute(updateQuery, [
        data.password, 
        data.firstname, 
        data.lastname, 
        data.birthdate, 
        data.gender, 
        data.country, 
        data.city, 
        data.address, 
        data.telephone,
        data.lat,
        data.lon, 
        username // identifier
    ]);

    if (result.affectedRows === 0) {
      return 'No user found with that username.';
    }

    return 'User details updated successfully.';
  } catch (err) {
    throw new Error('DB Update Error: ' + err.message);
  }
}

async function deleteUser(username) {
  try {
    const conn = await getConnection();

    const deleteQuery = `
      DELETE FROM users
      WHERE username = ?
    `;

    const [result] = await conn.execute(deleteQuery, [username]);

    if (result.affectedRows === 0) {
      return 'No user found with that username.';
    }

    return 'User deleted successfully.';
  } catch (err) {
    throw new Error('DB error: ' + err.message);
  }
}


module.exports = {getAllUsers, getUserByCredentials, updateUser, deleteUser, checkGlobalUniqueness};