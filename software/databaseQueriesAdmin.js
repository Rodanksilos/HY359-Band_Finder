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

async function getAdminStats() {
    try {
        const conn = await getConnection();
        
        // 1. Bands per City 
        const [bandsByCity] = await conn.execute(
            'SELECT band_city, COUNT(*) as count FROM bands GROUP BY band_city'
        );
        
        // 2. Event Counts (Public vs Private) 
        const [pubCount] = await conn.execute('SELECT COUNT(*) as count FROM public_events');
        const [privCount] = await conn.execute('SELECT COUNT(*) as count FROM private_events');
        
        // 3. User vs Band Ratio 
        const [userTotal] = await conn.execute('SELECT COUNT(*) as count FROM users');
        const [bandTotal] = await conn.execute('SELECT COUNT(*) as count FROM bands');

        // 4. Revenue: 15% of private events with status "done" 
        const [revenue] = await conn.execute(
            'SELECT SUM(price * 0.15) as total_profit FROM private_events WHERE status = "done"'
        );

        return {
            bandsByCity,
            eventStats: { public: pubCount[0].count, private: privCount[0].count },
            userCounts: { users: userTotal[0].count, bands: bandTotal[0].count },
            totalProfit: parseFloat(revenue[0].total_profit) || 0
        };
    } catch (err) {
        throw new Error('Admin Stats DB Error: ' + err.message);
    }
}

module.exports = {getAdminStats}