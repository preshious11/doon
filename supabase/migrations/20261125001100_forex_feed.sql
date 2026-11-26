-- FXStreet refuses requests from the database's address (HTTP 403), so forex news comes from Investing.com instead.
update sources set name = 'Investing.com', url = 'https://www.investing.com/rss/news_1.rss' where name = 'FXStreet';
