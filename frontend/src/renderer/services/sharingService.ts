import { api } from "../api/client";

export const shareList = async (listId: string) => {
    const res = await api.post(`/api/shared/${listId}`);
    return res.data; 
}

export const getListUsers = async (listId: string) => {
    const res = await api.get(`/api/shared/${listId}/users`);
    return res.data;
}

export const removeListUser = async (listId: string, userId: string) => {
    const res = await api.delete(`/api/shared/${listId}/users/${userId}`);
    return res.data;
}