import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getDatabase } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyDeZ3jhxqCJeOX93gHaxjFkM_6FEH7vOog",
  authDomain: "my-game-e8084.firebaseapp.com",
   databaseURL: "https://my-game-e8084-default-rtdb.firebaseio.com/",
  projectId: "my-game-e8084",
  storageBucket: "my-game-e8084.firebasestorage.app",
  messagingSenderId: "4480024768",
  appId: "1:4480024768:web:ca88603dc6f0fcd531ed25",
  measurementId: "G-KVFZHF7VQL"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const database = getDatabase(app);
