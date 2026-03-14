import jwt from 'jsonwebtoken';

export const generateAccessToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });

export const generateRefreshToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET + '_refresh', {
    expiresIn: '30d',
  });

export const verifyRefreshToken = (token) =>
  jwt.verify(token, process.env.JWT_SECRET + '_refresh');
