import React, { useEffect, useState } from 'react';
import axios from 'axios';

export default function ListView({ token }) {
    const [lists, setLists] = useState([]);
    useEffect(() => {
        axios.get('http://localhost:4000/lists', { headers: { Authorization: 'Bearer ' + token } })
            .then(res => setLists(res.data));
    }, [token]);

    return (
        <div>
            <h2>Your Lists</h2>
            <ul>
                {lists.map(l => <li key={l.id}>{l.title}</li>)}
            </ul>
        </div>
    );
}